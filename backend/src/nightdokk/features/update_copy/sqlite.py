import fcntl
import os
import sqlite3
import sys
from collections.abc import Generator
from contextlib import closing, contextmanager
from pathlib import Path

from nightdokk.adapters.sqlite.database import (
    Database,
    applied_migrations,
    migration_directories,
    migration_files,
)
from nightdokk.features.connected_devices.sqlite import keep_only_current_access

_BROKEN = (sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB)


class MissingCopyError(RuntimeError):
    def __init__(self, copy: Path) -> None:
        super().__init__(f"The database was updated, and its copy {copy} is missing")


@contextmanager
def _database_errors() -> Generator[None]:
    try:
        yield
    except sqlite3.Error as error:
        raise RuntimeError(f"The database could not be copied: {error}") from error


def _sync(path: Path) -> None:
    descriptor = os.open(path, os.O_RDONLY)
    try:
        if sys.platform == "darwin":
            fcntl.fcntl(descriptor, fcntl.F_FULLFSYNC)
        else:
            os.fsync(descriptor)
    finally:
        os.close(descriptor)


def _beside(path: Path, suffix: str) -> Path:
    return path.with_name(path.name + suffix)


def _remove_logs(path: Path) -> None:
    for suffix in ("-wal", "-shm"):
        _beside(path, suffix).unlink(missing_ok=True)


def _applied(path: Path, busy_seconds: float) -> set[str] | None:
    if not path.exists():
        return None
    try:
        with closing(
            sqlite3.connect(f"{path.as_uri()}?mode=rw", uri=True, timeout=busy_seconds)
        ) as conn:
            return applied_migrations(conn)
    except sqlite3.Error as error:
        if (error.sqlite_errorcode or 0) & 0xFF in _BROKEN:
            return None
        raise


def _fold_log_into(path: Path, busy_seconds: float) -> None:
    with closing(sqlite3.connect(path, timeout=busy_seconds)) as conn:
        busy = conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]
    if busy:
        raise RuntimeError(f"{path} is in use")


def _refuse_shared_files(*databases: Path) -> None:
    seen: set[Path] = set()
    for database in databases:
        pending = _beside(database, ".pending")
        files = {_beside(path, end) for path in (database, pending) for end in ("", "-wal", "-shm")}
        if seen & files:
            raise RuntimeError(f"{database} is already used for another copy of the database")
        seen |= files


def _check_every_page(copy: Path, busy_seconds: float) -> None:
    with closing(sqlite3.connect(copy, timeout=busy_seconds)) as conn:
        found = conn.execute("PRAGMA integrity_check(1)").fetchone()[0]
    if found != "ok":
        raise RuntimeError(f"The copy {copy} is damaged: {found}")


class UpdateCopy:
    def __init__(self, database: Path, copy: Path, *, busy_seconds: float = 5) -> None:
        self._busy_seconds = busy_seconds
        self._database = database
        self._copy = copy

    @_database_errors()
    def make(self) -> None:
        _refuse_shared_files(self._database, self._copy)
        if not self._database.is_file():
            raise FileNotFoundError(f"There is no database at {self._database}")
        self._copy.parent.mkdir(parents=True, exist_ok=True)
        if self._copy.parent.stat().st_dev != self._database.stat().st_dev:
            raise RuntimeError(f"{self._copy} must be on the same disk as {self._database}")
        pending = _beside(self._copy, ".pending")
        for old in (pending, self._copy):
            old.unlink(missing_ok=True)
            _remove_logs(old)
        source = Database(self._database)
        try:
            source.backup_to(pending)
        finally:
            source.close()
        _sync(pending)
        pending.replace(self._copy)
        _sync(self._copy.parent)

    @_database_errors()
    def restore(self, replaced: Path) -> bool:
        _refuse_shared_files(self._database, self._copy, replaced)
        current = _applied(self._database, self._busy_seconds)
        if not self._copy.exists():
            known = {path.name for path in migration_files(migration_directories())}
            if current is None or current - known:
                raise MissingCopyError(self._copy)
            return False
        before = _applied(self._copy, self._busy_seconds)
        if not before:
            raise RuntimeError(f"The copy {self._copy} cannot be read")
        if current == before:
            return False
        _check_every_page(self._copy, self._busy_seconds)
        keep_only_current_access(self._copy, self._database)
        _fold_log_into(self._copy, self._busy_seconds)
        _sync(self._copy)
        if current is not None:
            _fold_log_into(self._database, self._busy_seconds)
        self._replace_database(replaced)
        return True

    def _replace_database(self, replaced: Path) -> None:
        if self._database.exists() and not self._is_kept_as(replaced):
            replaced.unlink(missing_ok=True)
            _remove_logs(replaced)
            os.link(self._database, replaced)
        log = _beside(self._database, "-wal")
        if log.exists():
            log.replace(_beside(replaced, "-wal"))
        _remove_logs(self._database)
        _sync(replaced.parent)
        self._copy.replace(self._database)
        _sync(self._database.parent)
        _sync(self._copy.parent)

    def _is_kept_as(self, replaced: Path) -> bool:
        return replaced.exists() and replaced.samefile(self._database)
