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


def _is_broken(error: sqlite3.Error) -> bool:
    return (error.sqlite_errorcode or 0) & 0xFF in _BROKEN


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


def _exists(path: Path) -> bool:
    try:
        path.stat()
    except FileNotFoundError:
        return False
    return True


def _remove_logs(path: Path) -> None:
    for suffix in ("-wal", "-shm"):
        _beside(path, suffix).unlink(missing_ok=True)


def _applied(path: Path, busy_seconds: float) -> set[str] | None:
    if not _exists(path):
        return None
    try:
        with closing(
            sqlite3.connect(f"{path.as_uri()}?mode=rw", uri=True, timeout=busy_seconds)
        ) as conn:
            return applied_migrations(conn)
    except sqlite3.Error as error:
        if _is_broken(error):
            return None
        raise


def _fold_log_into(path: Path, busy_seconds: float) -> None:
    with closing(sqlite3.connect(path, timeout=busy_seconds)) as conn:
        busy = conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]
    if busy:
        raise RuntimeError(f"{path} is in use")


def _damage(path: Path, busy_seconds: float) -> str | None:
    try:
        with closing(sqlite3.connect(path, timeout=busy_seconds)) as conn:
            found = conn.execute("PRAGMA integrity_check(1)").fetchone()[0]
    except sqlite3.Error as error:
        if _is_broken(error):
            return str(error)
        raise
    return None if found == "ok" else found


class UpdateCopy:
    def __init__(self, database: Path, *, busy_seconds: float = 5) -> None:
        self._busy_seconds = busy_seconds
        self._database = database.resolve()
        self._folder = _beside(self._database, ".versions")
        self._copy = self._folder / "before-update.db"
        self._replaced = self._folder / "replaced.db"
        self.databases = (self._database, self._copy, self._replaced)

    @_database_errors()
    def make(self) -> None:
        if not self._database.is_file():
            raise FileNotFoundError(f"There is no database at {self._database}")
        self._prepare_folder()
        if self._folder.stat().st_dev != self._database.stat().st_dev:
            raise RuntimeError(f"{self._folder} must be on the same disk as {self._database}")
        pending = _beside(self._copy, ".pending")
        pending.unlink(missing_ok=True)
        _remove_logs(pending)
        source = Database(self._database)
        try:
            source.backup_to(pending)
        finally:
            source.close()
        self._migrations_of(pending)
        self._refuse_damage(pending)
        _sync(pending)
        _remove_logs(self._copy)
        pending.replace(self._copy)
        _sync(self._folder)

    @_database_errors()
    def restore(self) -> bool:
        self._prepare_folder()
        current = _applied(self._database, self._busy_seconds)
        if not _exists(self._copy):
            known = {path.name for path in migration_files(migration_directories())}
            if current is None or current - known:
                raise MissingCopyError(self._copy)
            return False
        if current == self._migrations_of(self._copy):
            return False
        self._refuse_damage(self._copy)
        trusted = current is not None and not _damage(self._database, self._busy_seconds)
        keep_only_current_access(self._copy, self._database if trusted else None)
        _fold_log_into(self._copy, self._busy_seconds)
        _sync(self._copy)
        self._refuse_database_in_use()
        self._replace_database()
        return True

    def _prepare_folder(self) -> None:
        if self._folder.is_symlink():
            raise RuntimeError(f"{self._folder} is a link, so another database may use it too")
        self._folder.mkdir(parents=True, exist_ok=True)

    def _migrations_of(self, copy: Path) -> set[str]:
        migrations = _applied(copy, self._busy_seconds)
        if not migrations:
            raise RuntimeError(f"The copy {copy} cannot be read")
        return migrations

    def _refuse_damage(self, copy: Path) -> None:
        if damage := _damage(copy, self._busy_seconds):
            raise RuntimeError(f"The copy {copy} is damaged: {damage}")

    def _refuse_database_in_use(self) -> None:
        if not _exists(self._database):
            return
        try:
            _fold_log_into(self._database, self._busy_seconds)
        except sqlite3.Error as error:
            if not _is_broken(error):
                raise

    def _replace_database(self) -> None:
        if _exists(self._database) and not self._is_kept():
            self._replaced.unlink(missing_ok=True)
            _remove_logs(self._replaced)
            os.link(self._database, self._replaced)
        log = _beside(self._database, "-wal")
        if _exists(log):
            log.replace(_beside(self._replaced, "-wal"))
        _remove_logs(self._database)
        _sync(self._folder)
        self._copy.replace(self._database)
        _sync(self._database.parent)
        _sync(self._folder)

    def _is_kept(self) -> bool:
        return _exists(self._replaced) and self._replaced.samefile(self._database)
