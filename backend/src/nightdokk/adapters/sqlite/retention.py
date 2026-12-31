import json
import sqlite3
from datetime import datetime
from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SESSION_COLUMNS, row_to_session
from nightdokk.core.models import (
    Session,
)
from nightdokk.core.ports import BackupFailedError
from nightdokk.core.state_machine import TERMINAL_STATES


class SqliteRetentionRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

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
                WHERE sessions.state IN (SELECT value FROM json_each(?))
                  AND julianday(sessions.finished_at) < julianday(?)
                  AND NOT EXISTS (
                      SELECT 1 FROM orchestrator_runs AS r
                      WHERE r.id = sessions.orchestrator_run_id
                        AND r.state IN ('queued', 'running', 'waiting_input', 'paused_limit')
                        AND sessions.rowid = (
                            SELECT MAX(previous.rowid) FROM sessions AS previous
                            WHERE previous.orchestrator_run_id = r.id
                        )
                  )
                """,  # noqa: S608
                (json.dumps(tuple(TERMINAL_STATES)), cutoff.isoformat()),
            ).fetchall()
        return [row_to_session(row) for row in rows]

    def is_last_in_workspace(self, session_id: UUID) -> bool:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT 1 FROM sessions AS s
                JOIN sessions AS later
                  ON later.branch_name = s.branch_name
                 AND (later.created_at, later.id) > (s.created_at, s.id)
                WHERE s.id = ?
                LIMIT 1
                """,
                (str(session_id),),
            ).fetchone()
        return row is None

    def compact(self) -> None:
        self._database.compact()

    def backup_to(self, dest_path: Path) -> None:
        try:
            self._database.backup_to(dest_path)
        except sqlite3.Error as exc:
            raise BackupFailedError(f"The database could not be copied: {exc}") from exc

    def auto_backup(self) -> bool:
        with self._database.connect() as conn:
            row = conn.execute("SELECT auto_backup FROM settings WHERE id = 1").fetchone()
        return bool(row["auto_backup"])

    def set_auto_backup(self, enabled: bool) -> None:
        with self._database.write() as conn:
            conn.execute("UPDATE settings SET auto_backup = ? WHERE id = 1", (int(enabled),))
