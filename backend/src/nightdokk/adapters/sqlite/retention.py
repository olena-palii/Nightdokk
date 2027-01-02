import logging
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from threading import Lock
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SESSION_COLUMNS, row_to_session
from nightdokk.core.models import (
    Session,
)
from nightdokk.core.ports import BackupFailedError

_logger = logging.getLogger(__name__)


class SqliteRetentionRepository:
    def __init__(self, database: Database) -> None:
        self._database = database
        self._unsaved: tuple[str | None] | None = None
        self._state = Lock()

    def prune_events_before(self, cutoff: datetime) -> None:
        with self._database.write() as conn:
            conn.execute(
                "DELETE FROM events WHERE julianday(created_at) < julianday(?)",
                (cutoff.isoformat(),),
            )

    def expired_sessions(self, cutoff: datetime) -> list[Session]:
        with self._database.connect() as conn:
            rows = conn.execute(
                f"""
                SELECT {SESSION_COLUMNS} FROM sessions
                WHERE julianday(sessions.archived_at) < julianday(?)
                """,  # noqa: S608
                (cutoff.isoformat(),),
            ).fetchall()
        return [row_to_session(row) for row in rows]

    def is_last_in_expired_workspace(self, session_id: UUID, cutoff: datetime) -> bool:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT 1 FROM sessions AS s
                JOIN sessions AS one ON one.branch_name = s.branch_name
                WHERE s.id = ?
                  AND ((one.created_at, one.id) > (s.created_at, s.id)
                       OR one.archived_at IS NULL
                       OR julianday(one.archived_at) >= julianday(?))
                LIMIT 1
                """,
                (str(session_id), cutoff.isoformat()),
            ).fetchone()
        return row is None

    def compact(self) -> None:
        self._database.compact()

    def backup_to(self, dest_path: Path) -> None:
        try:
            self._database.backup_to(dest_path)
            with closing(sqlite3.connect(dest_path)) as copy:
                with copy:
                    copy.execute("UPDATE settings SET backup_failure = NULL")
                found = str(copy.execute("PRAGMA quick_check(1)").fetchone()[0])
        except sqlite3.Error as exc:
            raise BackupFailedError(f"The database could not be copied: {exc}") from exc
        if found != "ok":
            raise BackupFailedError(f"The copy did not pass SQLite's quick_check: {found}")

    def auto_backup(self) -> bool:
        with self._database.connect() as conn:
            row = conn.execute("SELECT auto_backup FROM settings WHERE id = 1").fetchone()
        return bool(row["auto_backup"])

    def set_auto_backup(self, enabled: bool) -> None:
        with self._state:
            with self._database.write() as conn:
                conn.execute(
                    "UPDATE settings SET auto_backup = ?, backup_failure = NULL WHERE id = 1",
                    (int(enabled),),
                )
            self._unsaved = None

    def backup_state(self) -> tuple[bool, str | None]:
        with self._state:
            with self._database.connect() as conn:
                row = conn.execute(
                    "SELECT auto_backup, backup_failure FROM settings WHERE id = 1"
                ).fetchone()
            failure = row["backup_failure"] if self._unsaved is None else self._unsaved[0]
        return bool(row["auto_backup"]), failure

    def set_backup_failure(self, failure: str | None) -> None:
        with self._state:
            try:
                with self._database.write() as conn:
                    conn.execute("UPDATE settings SET backup_failure = ? WHERE id = 1", (failure,))
            except sqlite3.Error:
                self._unsaved = (failure,)
                _logger.exception("The result of the backup could not be saved")
            else:
                self._unsaved = None
