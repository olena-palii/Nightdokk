from datetime import datetime
from pathlib import Path
from sqlite3 import Row
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.pull_request_checks import Judgement, Verdict
from nightdokk.core.pull_requests import PullRequest, RemoteProblem
from nightdokk.features.pull_requests.models import Publication, Published


def _published(row: Row) -> Published:
    judged, read_at = row["judgement_json"], row["read_at"]
    return Published(
        run_id=UUID(row["run_id"]),
        number=row["number"],
        commit=row["published_commit"],
        url=row["url"],
        waiting_since=datetime.fromisoformat(row["waiting_since"]),
        judgement=None if judged is None else Judgement.model_validate_json(judged),
        read_at=None if read_at is None else datetime.fromisoformat(read_at),
    )


class SqlitePullRequestRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def add(self, run_id: UUID, commit: str) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO run_pull_requests (run_id, wanted_commit) VALUES (?, ?)
                ON CONFLICT (run_id) DO UPDATE
                SET wanted_commit = excluded.wanted_commit, problem = NULL, problem_message = NULL
                WHERE wanted_commit <> excluded.wanted_commit
                """,
                (str(run_id), commit),
            )

    def unfinished(self) -> list[Publication]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT q.run_id, q.wanted_commit, q.url, r.state, p.repo_path, p.default_branch
                FROM run_pull_requests AS q
                JOIN orchestrator_runs AS r ON r.id = q.run_id
                JOIN projects AS p ON p.id = r.project_id
                WHERE (q.state IS NULL OR q.state = 'open')
                  AND (
                    r.state = 'cancelled'
                    OR (
                      r.state IN ('running', 'paused_limit', 'waiting_input')
                      AND q.published_commit IS NOT q.wanted_commit
                    )
                  )
                ORDER BY r.created_at, r.id
                """
            ).fetchall()
        return [
            Publication(
                run_id=UUID(row["run_id"]),
                branch=f"nightdokk/{row['run_id']}",
                commit=row["wanted_commit"],
                folder=Path(row["repo_path"]),
                base=row["default_branch"],
                cancelled=row["state"] == "cancelled",
                url=row["url"],
            )
            for row in rows
        ]

    def save_published(self, publication: Publication, found: PullRequest, at: datetime) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests
                SET published_commit = ?, number = ?, url = ?, state = ?,
                    waiting_since = ?, judgement_json = NULL, read_at = NULL,
                    problem = NULL, problem_message = NULL
                WHERE run_id = ?
                """,
                (
                    publication.commit,
                    found.number,
                    found.url,
                    found.state,
                    at.isoformat(),
                    str(publication.run_id),
                ),
            )

    def save_ended(self, run_id: UUID, found: PullRequest | None) -> None:
        number, url, state = (
            (None, None, "none") if found is None else (found.number, found.url, found.state)
        )
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests
                SET number = ?, url = ?, state = ?, problem = NULL, problem_message = NULL
                WHERE run_id = ?
                """,
                (number, url, state, str(run_id)),
            )

    def save_problem(self, run_id: UUID, commit: str, problem: RemoteProblem, message: str) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests SET problem = ?, problem_message = ?
                WHERE run_id = ? AND wanted_commit = ? AND (state IS NULL OR state = 'open')
                """,
                (problem, message, str(run_id), commit),
            )

    def published(self) -> list[Published]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT q.* FROM run_pull_requests AS q
                JOIN orchestrator_runs AS r ON r.id = q.run_id
                WHERE q.state = 'open' AND q.published_commit = q.wanted_commit
                  AND q.waiting_since IS NOT NULL
                  AND r.state IN ('running', 'paused_limit', 'waiting_input')
                ORDER BY r.created_at, r.id
                """
            ).fetchall()
        return [_published(row) for row in rows]

    def save_judgement(self, judged: Published) -> None:
        judgement, read_at = judged.judgement, judged.read_at
        if judgement is None or read_at is None:
            raise ValueError("Only a pull request that was read has a judgement")
        ended = judgement.verdict in (Verdict.CLOSED, Verdict.MERGED)
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests
                SET judgement_json = ?, read_at = ?, waiting_since = ?, state = ?,
                    problem = NULL, problem_message = NULL
                WHERE run_id = ? AND wanted_commit = ? AND state = 'open'
                """,
                (
                    judgement.model_dump_json(),
                    read_at.isoformat(),
                    judged.waiting_since.isoformat(),
                    judgement.verdict if ended else "open",
                    str(judged.run_id),
                    judged.commit,
                ),
            )
