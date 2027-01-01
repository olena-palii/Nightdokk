from datetime import datetime
from pathlib import Path
from sqlite3 import Row
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.remote_problems import save_remote_problem
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_request_checks import Judgement, Verdict
from nightdokk.core.pull_requests import RemoteError
from nightdokk.features.request_checks.models import Published


def _published(row: Row, folder: Path) -> Published:
    judged, read_at = row["judgement_json"], row["read_at"]
    return Published(
        run_id=UUID(row["run_id"]),
        number=row["number"],
        commit=row["published_commit"],
        folder=folder,
        base=row["default_branch"],
        published_at=datetime.fromisoformat(row["published_at"]),
        judgement=None if judged is None else Judgement.model_validate_json(judged),
        read_at=None if read_at is None else datetime.fromisoformat(read_at),
    )


class SqliteRequestChecksRepository:
    def __init__(self, database: Database, copies: Path) -> None:
        self._database = database
        self._copies = copies

    def published(self) -> list[Published]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT q.*, r.project_id, p.default_branch
                FROM run_pull_requests AS q
                JOIN orchestrator_runs AS r ON r.id = q.run_id
                JOIN projects AS p ON p.id = r.project_id
                WHERE q.state = 'open' AND q.published_commit = q.wanted_commit
                  AND q.published_at IS NOT NULL
                  AND r.state IN ('running', 'paused_limit', 'waiting_input')
                ORDER BY r.created_at, r.id
                """
            ).fetchall()
        return [_published(row, self._copies / row["project_id"]) for row in rows]

    def save_judgement(self, published: Published, judgement: Judgement, at: datetime) -> None:
        ended = judgement.verdict in (Verdict.CLOSED, Verdict.MERGED)
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests
                SET judgement_json = ?, read_at = ?, state = ?,
                    problem = NULL, problem_message = NULL
                WHERE run_id = ? AND wanted_commit = ? AND state = 'open'
                """,
                (
                    judgement.model_dump_json(),
                    at.isoformat(),
                    judgement.verdict if ended else "open",
                    str(published.run_id),
                    published.commit,
                ),
            )
            if judgement.verdict in (Verdict.PASSED, Verdict.FAILED):
                conn.execute(
                    "UPDATE run_commits SET checks_passed = ? WHERE run_id = ? AND commit_sha = ?",
                    (
                        int(judgement.verdict == Verdict.PASSED),
                        str(published.run_id),
                        published.commit,
                    ),
                )

    def save_problem(self, run_id: UUID, exc: RemoteError | VcsError) -> None:
        save_remote_problem(self._database, run_id, exc)
