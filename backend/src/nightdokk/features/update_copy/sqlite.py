import os
import sqlite3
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
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def _applied(path: Path) -> set[str] | None:
    try:
        with closing(sqlite3.connect(f"{path.as_uri()}?mode=rw", uri=True)) as conn:
            return applied_migrations(conn)
    except sqlite3.Error:
        return None


def _fold_log_into(path: Path) -> None:
    try:
        with closing(sqlite3.connect(path)) as conn:
            conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
    except sqlite3.Error:
        return


class UpdateCopy:
    def __init__(self, database: Path, copy: Path) -> None:
        self._database = database
        self._copy = copy

    @_database_errors()
    def make(self) -> None:
        if not self._database.is_file():
            raise FileNotFoundError(f"There is no database at {self._database}")
        self._copy.parent.mkdir(parents=True, exist_ok=True)
        pending = self._copy.with_name(f"{self._copy.name}.pending")
        pending.unlink(missing_ok=True)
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
        current = _applied(self._database)
        if not self._copy.exists():
            known = {path.name for path in migration_files(migration_directories())}
            if current is None or current - known:
                raise MissingCopyError(self._copy)
            return False
        before = _applied(self._copy)
        if not before:
            raise RuntimeError(f"The copy {self._copy} cannot be read")
        if current == before:
            return False
        keep_only_current_access(self._copy, self._database)
        _sync(self._copy)
        _fold_log_into(self._database)
        self._replace_database(replaced)
        return True

    def _replace_database(self, replaced: Path) -> None:
        replaced.unlink(missing_ok=True)
        if self._database.exists():
            os.link(self._database, replaced)
        for suffix in ("-wal", "-shm"):
            self._database.with_name(self._database.name + suffix).unlink(missing_ok=True)
        self._copy.replace(self._database)
        _sync(self._database.parent)
