import sqlite3
from contextlib import closing
from pathlib import Path

from nightdokk.adapters.sqlite.database import (
    Database,
    applied_migrations,
    is_locked,
    migration_directories,
    migration_files,
)
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.features.doctor_database.models import (
    BusyDatabase,
    CurrentDatabase,
    DatabaseState,
    MissingDatabase,
    NewerDatabase,
    OutdatedDatabase,
    UnusableDatabase,
)


class SqliteDatabaseProbe:
    def __init__(self, path: Path, *, busy_seconds: float = 5) -> None:
        self._path = path
        self._busy_seconds = busy_seconds

    def inspect(self) -> DatabaseState:
        if not self._path.exists():
            return MissingDatabase()
        try:
            return self._inspect_existing()
        except sqlite3.Error as error:
            primary = (error.sqlite_errorcode or 0) & 0xFF
            if primary in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                return BusyDatabase()
            return UnusableDatabase(str(error))

    def _inspect_existing(self) -> DatabaseState:
        uri = f"{self._path.as_uri()}?mode=rw"
        with closing(
            sqlite3.connect(uri, uri=True, isolation_level=None, timeout=self._busy_seconds)
        ) as conn:
            applied = applied_migrations(conn)
            conn.execute("BEGIN IMMEDIATE")
            conn.execute("CREATE TABLE doctor_write_probe (value)")
            conn.execute("ROLLBACK")
        known = {path.name for path in migration_files(migration_directories())}
        if unknown := applied - known:
            return NewerDatabase(tuple(sorted(unknown)))
        if pending := known - applied:
            return OutdatedDatabase(tuple(sorted(pending)))
        repository = SqliteRetentionRepository(Database(self._path))
        return CurrentDatabase(
            bool(repository.auto_backup()), is_locked(self._path), repository.backup_failure()
        )
