import fcntl
import os
import sqlite3
import sys
from collections.abc import Generator
from contextlib import closing, contextmanager
from pathlib import Path
from shutil import disk_usage

from nightdokk.adapters.sqlite.database import (
    Database,
    applied_migrations,
    migration_directories,
    migration_files,
)
from nightdokk.features.connected_devices.sqlite import keep_only_current_access

_BROKEN = (sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB)
_LOGS = ("-wal", "-journal")
_SPACE_LEFT_FREE = 16 * 1024 * 1024


def _is_broken(error: sqlite3.Error) -> bool:
    return (error.sqlite_errorcode or 0) & 0xFF in _BROKEN


class MissingCopyError(RuntimeError):
    def __init__(self, copy: Path) -> None:
        super().__init__(
            f"The database was updated or is damaged, and {copy} has no copy to put back"
        )


class UnfinishedRestoreError(RuntimeError):
    def __init__(self, database: Path) -> None:
        super().__init__(
            f"Putting back {database} was cut off. Run npm start to finish it. "
            "If you started that by hand, run python -m nightdokk update-copy restore again"
        )


@contextmanager
def _database_errors() -> Generator[None]:
    try:
        yield
    except sqlite3.Error as error:
        raise RuntimeError(f"The database could not be copied or put back: {error}") from error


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


def _exists(path: Path) -> bool:
    try:
        path.stat()
    except FileNotFoundError:
        return False
    return True


def _has_content(path: Path) -> bool:
    return _exists(path) and path.stat().st_size > 0


def _is_same_file(one: Path, other: Path) -> bool:
    return _exists(one) and _exists(other) and one.samefile(other)


def _remove_logs(path: Path) -> None:
    for suffix in (*_LOGS, "-shm"):
        _beside(path, suffix).unlink(missing_ok=True)


def _applied(conn: sqlite3.Connection) -> set[str]:
    try:
        return applied_migrations(conn)
    except sqlite3.Error as error:
        if _is_broken(error):
            return set()
        raise


def _damage(conn: sqlite3.Connection) -> str | None:
    try:
        found = conn.execute("PRAGMA integrity_check(1)").fetchone()[0]
    except sqlite3.Error as error:
        if _is_broken(error):
            return str(error)
        raise
    return None if found == "ok" else found


def _write_the_log_if_there_is_space(database: Path, conn: sqlite3.Connection) -> None:
    log = _beside(database, "-wal")
    if _has_content(log) and disk_usage(log).free < log.stat().st_size + _SPACE_LEFT_FREE:
        return
    conn.execute("PRAGMA fullfsync = ON")
    try:
        busy = conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]
    except sqlite3.Error as error:
        if _is_broken(error) or error.sqlite_errorcode == sqlite3.SQLITE_FULL:
            return
        raise
    if busy:
        raise RuntimeError(f"The log of {database} is in use")


@contextmanager
def _only_user_of(path: Path, busy_seconds: float) -> Generator[sqlite3.Connection]:
    with closing(sqlite3.connect(path, timeout=busy_seconds, isolation_level=None)) as conn:
        conn.setconfig(sqlite3.SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, True)
        try:
            conn.execute("PRAGMA locking_mode = EXCLUSIVE")
            conn.execute("BEGIN EXCLUSIVE")
            conn.execute("COMMIT")
        except sqlite3.Error as error:
            if not _is_broken(error):
                raise RuntimeError(f"{path} cannot be used alone: {error}") from error
        yield conn


class UpdateCopy:
    def __init__(self, database: Path, *, busy_seconds: float = 5) -> None:
        self._busy_seconds = busy_seconds
        self._database = database.resolve()
        self._folder = _beside(self._database, ".versions")
        self._copy = self._folder / "before-update.db"
        self._pending = _beside(self._copy, ".pending")
        self._replaced = self._folder / "replaced.db"

    @_database_errors()
    def make(self) -> None:
        if not self._database.is_file():
            raise FileNotFoundError(f"There is no database at {self._database}")
        self._folder.mkdir(exist_ok=True)
        if self._folder.stat().st_dev != self._database.stat().st_dev:
            raise RuntimeError(f"{self._folder} must be on the same disk as {self._database}")
        self.refuse_unfinished_restore()
        self._pending.unlink(missing_ok=True)
        _remove_logs(self._pending)
        self._pending.touch(mode=0o600, exist_ok=False)
        source = Database(self._database)
        try:
            source.backup_to(self._pending)
        finally:
            source.close()
        self._prepare(self._pending)
        _sync(self._pending)
        _remove_logs(self._copy)
        self._pending.replace(self._copy)
        self._sync_folders()

    def refuse_unfinished_restore(self) -> None:
        if self._is_put_aside():
            raise UnfinishedRestoreError(self._database)

    def _has_copy(self) -> bool:
        return _exists(self._copy) and not _is_same_file(self._copy, self._database)

    @_database_errors()
    def restore(self) -> bool:
        is_finished = _is_same_file(self._copy, self._database)
        if _exists(self._database):
            with _only_user_of(self._database, self._busy_seconds) as conn:
                can_stay = self._can_stay(conn)
                if not can_stay:
                    self._put_back(conn)
        elif _exists(_beside(self._database, "-wal")):
            raise RuntimeError(f"{self._database} is missing, but its log is still there")
        else:
            can_stay = False
            self._put_back(None)
        if can_stay and not is_finished:
            return False
        self._sync_folders()
        return True

    def _can_stay(self, conn: sqlite3.Connection) -> bool:
        current = _applied(conn)
        if not current or self._is_put_aside():
            return False
        if self._has_copy():
            with closing(sqlite3.connect(self._copy, timeout=self._busy_seconds)) as copy:
                is_old = current == _applied(copy)
        else:
            is_old = current <= {path.name for path in migration_files(migration_directories())}
        return is_old and _damage(conn) is None

    def _put_back(self, current: sqlite3.Connection | None) -> None:
        if not self._has_copy():
            raise MissingCopyError(self._copy)
        self._prepare(self._copy)
        if not self._is_log_put_aside():
            keep_only_current_access(self._copy, current)
            _sync(self._copy)
            if current is not None:
                _write_the_log_if_there_is_space(self._database, current)
        if current is not None:
            self._put_the_database_aside()
        self._pending.unlink(missing_ok=True)
        os.link(self._copy, self._pending)
        self._sync_folders()
        self._pending.replace(self._database)

    def _prepare(self, copy: Path) -> None:
        with closing(sqlite3.connect(copy, timeout=self._busy_seconds)) as conn:
            damage = _damage(conn)
            if damage or not _applied(conn):
                raise RuntimeError(f"The copy {copy} is damaged: {damage or 'it is empty'}")
            conn.execute("PRAGMA fullfsync = ON")
            if conn.execute("PRAGMA journal_mode = DELETE").fetchone()[0] != "delete":
                raise RuntimeError(f"The log of the copy {copy} is in use")

    def _put_the_database_aside(self) -> None:
        if not self._is_put_aside():
            self._replaced.unlink(missing_ok=True)
            _remove_logs(self._replaced)
            os.link(self._database, self._replaced)
            _sync(self._folder)
        for suffix in _LOGS:
            log, kept = (_beside(path, suffix) for path in (self._database, self._replaced))
            if _has_content(log) and not _exists(kept):
                log.replace(kept)
        _remove_logs(self._database)

    def _is_log_put_aside(self) -> bool:
        logs = (_beside(self._replaced, suffix) for suffix in _LOGS)
        return self._is_put_aside() and any(_has_content(log) for log in logs)

    def _is_put_aside(self) -> bool:
        return _is_same_file(self._replaced, self._database)

    def _sync_folders(self) -> None:
        _sync(self._folder)
        _sync(self._folder.parent)
