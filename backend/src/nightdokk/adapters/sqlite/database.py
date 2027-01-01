import fcntl
import hashlib
import logging
import os
import re
import sqlite3
from collections.abc import Generator, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

_MIGRATION_NAME_RE = re.compile(r"^(00[1-6]|\d{12})_[a-z0-9_]+\.sql$")
_ENGINE_MIGRATIONS = Path(__file__).parent / "migrations"
_FEATURES_DIR = Path(__file__).parents[2] / "features"
_UPDATE_COPY_RE = re.compile(r"schema-(\d{3}|\d{12})-[0-9a-f]{8}\.db")
_UPDATE_COPIES_KEPT = 3
_IDLE_CONNECTIONS = 4
_logger = logging.getLogger(__name__)


def lock_file(database: Path) -> Path:
    return database.with_name(f"{database.name}.lock")


def lock_database(database: Path) -> None:
    database.parent.mkdir(parents=True, exist_ok=True)
    lock = os.open(lock_file(database), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as exc:
        os.close(lock)
        raise RuntimeError(f"Another Nightdokk is already using {database}") from exc


def is_locked(database: Path) -> bool:
    try:
        lock = os.open(lock_file(database), os.O_RDONLY)
    except FileNotFoundError:
        return False
    try:
        fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
    except BlockingIOError:
        return True
    finally:
        os.close(lock)
    return False


def migration_directories() -> tuple[Path, ...]:
    return (_ENGINE_MIGRATIONS, *sorted(_FEATURES_DIR.glob("*/migrations")))


def migration_files(directories: Sequence[Path]) -> list[Path]:
    files = sorted(
        (path for directory in directories for path in directory.glob("*.sql")),
        key=lambda path: path.name,
    )
    names = [path.name for path in files]
    for name in names:
        if not _MIGRATION_NAME_RE.fullmatch(name):
            raise ValueError(f"Invalid migration filename: {name}")
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise ValueError(f"Migration names used twice: {', '.join(duplicates)}")
    return files


def apply_migrations(conn: sqlite3.Connection, migration_files: Sequence[Path]) -> list[str]:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            name TEXT PRIMARY KEY,
            applied_at TEXT NOT NULL
        );
        """
    )
    conn.commit()
    rows = conn.execute("SELECT name FROM schema_migrations;").fetchall()
    applied = {str(row[0]) for row in rows}
    if not applied:
        conn.execute("CREATE TEMP TABLE IF NOT EXISTS new_database (id INTEGER)")

    newly_applied: list[str] = []
    for migration_file in migration_files:
        name = migration_file.name
        if name in applied:
            continue
        sql = migration_file.read_text(encoding="utf-8")
        applied_at = datetime.now(UTC).isoformat()
        conn.executescript("BEGIN;\n" + sql)
        conn.execute(
            "INSERT INTO schema_migrations(name, applied_at) VALUES (?, ?);",
            (name, applied_at),
        )
        conn.execute("COMMIT;")
        newly_applied.append(name)

    return newly_applied


def applied_migrations(conn: sqlite3.Connection) -> set[str]:
    table = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations';")
    if table.fetchone() is None:
        return set()
    return {str(row[0]) for row in conn.execute("SELECT name FROM schema_migrations;")}


def _update_copy_name(applied: set[str]) -> str:
    listing = "".join(f"{name}\n" for name in sorted(applied))
    digest = hashlib.sha256(listing.encode()).hexdigest()[:8]
    return f"schema-{max(applied).split('_', 1)[0]}-{digest}.db"


def _prune_update_copies(backups: Path, newest: Path) -> None:
    older = sorted(
        (
            path
            for path in backups.iterdir()
            if _UPDATE_COPY_RE.fullmatch(path.name)
            and path != newest
            and not path.is_symlink()
            and path.is_file()
        ),
        key=lambda path: path.stat().st_mtime_ns,
        reverse=True,
    )
    for expired in older[_UPDATE_COPIES_KEPT - 1 :]:
        expired.unlink()


class Database:
    def __init__(self, path: Path) -> None:
        self._path = path
        self._writer: ContextVar[sqlite3.Connection | None] = ContextVar(
            "sqlite_writer", default=None
        )
        self._idle: list[sqlite3.Connection] = []
        self._idle_limit = _IDLE_CONNECTIONS
        self._idle_lock = Lock()

    @contextmanager
    def connect(self) -> Generator[sqlite3.Connection]:
        writer = self._writer.get()
        if writer is not None:
            yield writer
            return
        conn = self._take()
        try:
            yield conn
        finally:
            self._give_back(conn)

    def _take(self) -> sqlite3.Connection:
        with self._idle_lock:
            if self._idle:
                return self._idle.pop()
        return self._open()

    def _give_back(self, conn: sqlite3.Connection) -> None:
        if not conn.in_transaction:
            with self._idle_lock:
                if len(self._idle) < self._idle_limit:
                    self._idle.append(conn)
                    return
        conn.close()

    def _open(self) -> sqlite3.Connection:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self._path, check_same_thread=False)
        try:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA auto_vacuum = INCREMENTAL;")
            journal_row = conn.execute("PRAGMA journal_mode = WAL;").fetchone()
            journal_mode = str(journal_row[0]).lower() if journal_row is not None else ""
            if journal_mode != "wal":
                raise RuntimeError(f"Expected SQLite WAL mode, got {journal_mode!r}")
            conn.execute("PRAGMA synchronous = FULL;")
            conn.execute("PRAGMA fullfsync = ON;")
            conn.execute("PRAGMA busy_timeout = 5000;")
            conn.execute("PRAGMA foreign_keys = ON;")
        except BaseException:
            conn.close()
            raise
        return conn

    def close(self) -> None:
        with self._idle_lock:
            self._idle_limit = 0
            idle, self._idle = self._idle, []
        for conn in idle:
            conn.close()

    @contextmanager
    def write(self) -> Generator[sqlite3.Connection]:
        writer = self._writer.get()
        if writer is not None:
            yield writer
            return
        with self.connect() as conn, conn:
            conn.execute("BEGIN IMMEDIATE")
            token = self._writer.set(conn)
            try:
                yield conn
            finally:
                self._writer.reset(token)

    def copy_before_update(
        self, backups: Path, directories: Sequence[Path] | None = None
    ) -> Path | None:
        if directories is None:
            directories = migration_directories()
        files = migration_files(directories)
        if not self._path.exists():
            return None
        with self.connect() as conn:
            applied = applied_migrations(conn)
        if not applied or applied.issuperset(path.name for path in files):
            return None
        destination = backups / _update_copy_name(applied)
        backups.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=backups) as directory:
            pending = Path(directory) / destination.name
            self.backup_to(pending)
            pending.replace(destination)
        _prune_update_copies(backups, destination)
        _logger.warning("Copied the database to %s before updating it", destination)
        return destination

    def migrate(self, directories: Sequence[Path] | None = None) -> list[str]:
        if directories is None:
            directories = migration_directories()
        files = migration_files(directories)
        with self.connect() as conn:
            return apply_migrations(conn, files)

    def compact(self) -> None:
        with self.connect() as conn:
            conn.execute("PRAGMA incremental_vacuum;").fetchall()
            checkpoint = conn.execute("PRAGMA wal_checkpoint(TRUNCATE);").fetchone()
        if checkpoint[0]:
            raise RuntimeError("SQLite WAL checkpoint was blocked by another connection")

    def backup_to(self, dest_path: Path) -> None:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as src:
            dst = sqlite3.connect(dest_path)
            try:
                src.backup(dst)
            finally:
                dst.close()
