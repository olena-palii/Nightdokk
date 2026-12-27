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
_SHARED_FIRST = 0x40000002
_SHARED_SIZE = 510


def _is_broken(error: sqlite3.Error) -> bool:
    return (error.sqlite_errorcode or 0) & 0xFF in _BROKEN


class MissingCopyError(RuntimeError):
    def __init__(self, copy: Path) -> None:
        super().__init__(f"The database was updated or is damaged, and its copy {copy} is missing")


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


def _exists(path: Path) -> bool:
    try:
        path.stat()
    except FileNotFoundError:
        return False
    return True


def _remove_logs(path: Path) -> None:
    for suffix in ("-wal", "-shm"):
        _beside(path, suffix).unlink(missing_ok=True)


def _applied(conn: sqlite3.Connection) -> set[str] | None:
    try:
        return applied_migrations(conn)
    except sqlite3.Error as error:
        if _is_broken(error):
            return None
        raise


def _damage(conn: sqlite3.Connection) -> str | None:
    try:
        found = conn.execute("PRAGMA integrity_check(1)").fetchone()[0]
    except sqlite3.Error as error:
        if _is_broken(error):
            return str(error)
        raise
    return None if found == "ok" else found


def _locked_exclusively(path: Path, conn: sqlite3.Connection) -> bool:
    try:
        conn.execute("PRAGMA locking_mode = EXCLUSIVE")
        conn.execute("BEGIN EXCLUSIVE")
        conn.execute("COMMIT")
    except sqlite3.Error as error:
        if _is_broken(error):
            return False
        raise RuntimeError(f"{path} is in use: {error}") from error
    return True


@contextmanager
def _lock_of_readers(path: Path) -> Generator[None]:
    with path.open("r+b") as file:
        try:
            fcntl.lockf(file, fcntl.LOCK_EX | fcntl.LOCK_NB, _SHARED_SIZE, _SHARED_FIRST)
        except (BlockingIOError, PermissionError) as error:
            raise RuntimeError(f"{path} is in use") from error
        yield


def _fold_the_log(conn: sqlite3.Connection) -> None:
    try:
        busy = conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]
    except sqlite3.Error as error:
        if _is_broken(error):
            return
        raise
    if busy:
        raise RuntimeError("The log of the database is in use")


@contextmanager
def _only_user_of(path: Path, busy_seconds: float) -> Generator[sqlite3.Connection | None]:
    with closing(sqlite3.connect(path, timeout=busy_seconds, isolation_level=None)) as conn:
        conn.execute("PRAGMA fullfsync = ON")
        if _locked_exclusively(path, conn):
            yield conn
            return
    with _lock_of_readers(path):
        yield None


class UpdateCopy:
    def __init__(self, database: Path, *, busy_seconds: float = 5) -> None:
        self._busy_seconds = busy_seconds
        self._database = database.resolve()
        self._folder = _beside(self._database, ".versions")
        self._copy = self._folder / "before-update.db"
        self._replaced = self._folder / "replaced.db"
        self._pending = _beside(self._copy, ".pending")
        self._staged = _beside(self._replaced, ".pending")
        self._earlier_log = _beside(self._replaced, ".earlier-wal")
        self.databases = (
            self._database,
            self._copy,
            self._pending,
            self._replaced,
            self._staged,
        )

    @_database_errors()
    def make(self) -> None:
        if not self._database.is_file():
            raise FileNotFoundError(f"There is no database at {self._database}")
        self._prepare_folder()
        if self._folder.stat().st_dev != self._database.stat().st_dev:
            raise RuntimeError(f"{self._folder} must be on the same disk as {self._database}")
        if self._is_put_aside():
            raise RuntimeError("A restore was cut off and must be repeated before a new copy")
        pending = self._pending
        pending.unlink(missing_ok=True)
        _remove_logs(pending)
        pending.touch(mode=0o600, exist_ok=False)
        source = Database(self._database)
        try:
            source.backup_to(pending)
        finally:
            source.close()
        self._migrations_of(pending)
        self._refuse_damage(pending)
        _sync(pending)
        self._fold_the_log_of_the_copy()
        pending.replace(self._copy)
        _sync(self._folder)
        _sync(self._folder.parent)

    @_database_errors()
    def restore(self) -> bool:
        self._prepare_folder()
        if not _exists(self._database):
            if _exists(_beside(self._database, "-wal")):
                raise RuntimeError(f"{self._database} is missing, but its log is still there")
            return self._restore_over(None)
        with _only_user_of(self._database, self._busy_seconds) as conn:
            return self._restore_over(conn)

    def _restore_over(self, conn: sqlite3.Connection | None) -> bool:
        current = None if conn is None else _applied(conn)
        was_cut_off = self._is_put_aside()
        if not _exists(self._copy):
            known = {path.name for path in migration_files(migration_directories())}
            if conn is None or not current or current - known or was_cut_off or _damage(conn):
                raise MissingCopyError(self._copy)
            return False
        same = self._migrations_of(self._copy) == current
        if conn and same and not was_cut_off:
            if _damage(conn):
                raise RuntimeError(f"{self._database} is damaged. Its copy: {self._copy}")
            return False
        self._copy.chmod(0o600)
        self._refuse_damage(self._copy)
        trusted = None if conn is None or current is None or _damage(conn) else conn
        keep_only_current_access(self._copy, trusted)
        self._fold_the_log_of_the_copy()
        _sync(self._copy)
        if conn is not None:
            _fold_the_log(conn)
        if _exists(self._database):
            self._put_the_database_aside()
        self._put_the_copy_in_place()
        return True

    def _fold_the_log_of_the_copy(self) -> None:
        if _exists(self._copy):
            with _only_user_of(self._copy, self._busy_seconds) as conn:
                if conn is not None:
                    _fold_the_log(conn)
        _remove_logs(self._copy)

    def _prepare_folder(self) -> None:
        for path in (self._folder, *self.databases):
            if path.is_symlink():
                raise RuntimeError(f"{path} is a link, so another database may use it too")
            if _exists(path) and path.stat().st_uid != os.geteuid():
                raise RuntimeError(f"{path} belongs to another user")
        self._folder.mkdir(parents=True, exist_ok=True)
        self._put_the_earlier_log_back()

    def _migrations_of(self, copy: Path) -> set[str]:
        with closing(sqlite3.connect(copy, timeout=self._busy_seconds)) as conn:
            migrations = _applied(conn)
        if not migrations:
            raise RuntimeError(f"The copy {copy} cannot be read")
        return migrations

    def _refuse_damage(self, copy: Path) -> None:
        with closing(sqlite3.connect(copy, timeout=self._busy_seconds)) as conn:
            damage = _damage(conn)
        if damage:
            raise RuntimeError(f"The copy {copy} is damaged: {damage}")

    def _put_the_earlier_log_back(self) -> None:
        log = _beside(self._replaced, "-wal")
        if _exists(self._earlier_log) and not _exists(log) and not self._is_put_aside():
            self._earlier_log.replace(log)

    def _put_the_database_aside(self) -> None:
        log, kept_log = (_beside(path, "-wal") for path in (self._database, self._replaced))
        if not self._is_put_aside():
            self._staged.unlink(missing_ok=True)
            os.link(self._database, self._staged)
            try:
                if _exists(kept_log):
                    kept_log.replace(self._earlier_log)
                _remove_logs(self._replaced)
                self._staged.replace(self._replaced)
            except OSError:
                self._put_the_earlier_log_back()
                raise
            _sync(self._folder)
        self._earlier_log.unlink(missing_ok=True)
        if _exists(log) and not _exists(kept_log):
            log.replace(kept_log)

    def _put_the_copy_in_place(self) -> None:
        _remove_logs(self._database)
        _sync(self._folder)
        self._copy.replace(self._database)
        _sync(self._database.parent)
        _sync(self._folder)

    def _is_put_aside(self) -> bool:
        return (
            _exists(self._database)
            and _exists(self._replaced)
            and self._replaced.samefile(self._database)
        )
