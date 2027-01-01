from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.local_checks.models import PendingCheck


class SqliteCheckRepository:
    def __init__(self, database: Database, home: Path) -> None:
        self._database = database
        self._home = home

    def is_checked(self, run_id: UUID) -> bool:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT 1 FROM orchestrator_runs AS r
                JOIN projects AS p ON p.id = r.project_id
                WHERE r.id = ? AND p.repo_path = ?
                """,
                (str(run_id), str(self._home)),
            ).fetchone()
        return row is not None

    def pending_checks(self) -> list[PendingCheck]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT h.run_id, h.commit_sha, p.repo_path
                FROM run_heads AS h
                JOIN run_commits AS c ON c.run_id = h.run_id AND c.commit_sha = h.commit_sha
                JOIN orchestrator_runs AS r ON r.id = h.run_id
                JOIN projects AS p ON p.id = r.project_id
                WHERE c.handed_over = 1 AND c.checks_passed IS NULL
                  AND r.state NOT IN ('failed', 'cancelled')
                  AND p.repo_path = ?
                  AND NOT EXISTS (SELECT 1 FROM run_copies AS g WHERE g.run_id = h.run_id)
                ORDER BY r.created_at, r.id
                """,
                (str(self._home),),
            ).fetchall()
        return [
            PendingCheck(UUID(row["run_id"]), str(row["commit_sha"]), Path(row["repo_path"]))
            for row in rows
        ]

    def record_verdict(self, run_id: UUID, commit: str, *, passed: bool) -> None:
        with self._database.write() as conn:
            updated = conn.execute(
                """
                UPDATE run_commits SET checks_passed = ?
                WHERE run_id = ? AND commit_sha = ? AND handed_over = 1
                  AND checks_passed IS NULL
                """,
                (int(passed), str(run_id), commit),
            ).rowcount
        if updated != 1:
            raise ValueError(f"Commit {commit} of run {run_id} is not waiting for a verdict")
