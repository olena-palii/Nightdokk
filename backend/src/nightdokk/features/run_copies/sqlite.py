from datetime import datetime
from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.run_copies.models import RunStart


class SqliteRunCopyRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def project_of(self, run_id: UUID) -> UUID | None:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT r.project_id FROM run_copies AS c
                JOIN orchestrator_runs AS r ON r.id = c.run_id WHERE c.run_id = ?
                """,
                (str(run_id),),
            ).fetchone()
        return None if row is None else UUID(row["project_id"])

    def starts(self) -> list[RunStart]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT r.id, r.project_id, p.repo_path, p.default_branch, c.fetched_at
                FROM orchestrator_runs AS r
                JOIN projects AS p ON p.id = r.project_id
                LEFT JOIN run_copies AS c ON c.run_id = r.id
                WHERE r.state IN ('queued', 'running')
                  AND NOT EXISTS (SELECT 1 FROM sessions AS s WHERE s.orchestrator_run_id = r.id)
                ORDER BY r.rowid
                """
            ).fetchall()
        return [
            RunStart(
                run_id=UUID(row["id"]),
                project_id=UUID(row["project_id"]),
                owners_folder=Path(row["repo_path"]),
                base=row["default_branch"],
                fetched_at=None
                if row["fetched_at"] is None
                else datetime.fromisoformat(row["fetched_at"]),
            )
            for row in rows
        ]

    def save_fetched(self, run_id: UUID, at: datetime) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO run_copies (run_id, fetched_at)
                SELECT :run, :at WHERE NOT EXISTS (
                    SELECT 1 FROM sessions WHERE orchestrator_run_id = :run
                )
                ON CONFLICT (run_id) DO UPDATE SET fetched_at = excluded.fetched_at
                """,
                {"run": str(run_id), "at": at.isoformat()},
            )
