from datetime import datetime
from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.remote_problems import save_remote_problem
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_request_checks import Judgement
from nightdokk.core.pull_requests import PullRequest, RemoteError
from nightdokk.features.pull_requests.models import (
    Publication,
    SavedRequest,
)


class SqlitePullRequestRepository:
    def __init__(self, database: Database, copies: Path) -> None:
        self._database = database
        self._copies = copies

    def add(self, run_id: UUID, commit: str) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO run_pull_requests (run_id, wanted_commit) VALUES (?, ?)
                ON CONFLICT (run_id) DO UPDATE
                SET wanted_commit = excluded.wanted_commit, problem = NULL, problem_message = NULL,
                    judgement_json = NULL, conflict_fix = NULL,
                    recheck = CASE WHEN recheck = 'reopening' THEN recheck END
                WHERE wanted_commit <> excluded.wanted_commit
                """,
                (str(run_id), commit),
            )

    def unfinished(self) -> list[Publication]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT q.run_id, q.wanted_commit, q.url, r.state, r.project_id, p.default_branch
                FROM run_pull_requests AS q
                JOIN orchestrator_runs AS r ON r.id = q.run_id
                JOIN projects AS p ON p.id = r.project_id
                WHERE (q.state IS NULL OR q.state = 'open')
                  AND q.recheck IS NOT 'reopening'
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
                folder=self._copies / row["project_id"],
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

    def save_problem(self, run_id: UUID, commit: str, exc: RemoteError | VcsError) -> None:
        save_remote_problem(self._database, run_id, commit, exc)

    def forget_conflict_fix(self, run_id: UUID) -> None:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE run_pull_requests SET conflict_fix = NULL WHERE run_id = ?", (str(run_id),)
            )

    def drop_approval(self, run_id: UUID) -> None:
        with self._database.write() as conn:
            conn.execute(
                "DELETE FROM run_approvals WHERE run_id = ? AND state IN ('wanted', 'refused')",
                (str(run_id),),
            )

    def stop_merge(self, run_id: UUID) -> None:
        with self._database.write() as conn:
            self.drop_approval(run_id)
            sent = conn.execute(
                """
                SELECT 1 FROM run_approvals AS a
                JOIN run_pull_requests AS q ON q.run_id = a.run_id
                WHERE a.run_id = ? AND a.state = 'sending' AND q.state = 'open'
                  AND a.commit_sha = q.wanted_commit
                """,
                (str(run_id),),
            ).fetchone()
            if sent is not None:
                raise ValueError("The merge is already on its way to GitHub")

    def request_of(self, run_id: UUID) -> SavedRequest | None:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT r.project_id, p.default_branch, q.state, q.wanted_commit, q.judgement_json,
                    q.conflict_fix, a.state AS merge
                FROM run_copies AS c
                JOIN orchestrator_runs AS r ON r.id = c.run_id
                JOIN projects AS p ON p.id = r.project_id
                LEFT JOIN run_pull_requests AS q ON q.run_id = c.run_id
                LEFT JOIN run_approvals AS a
                    ON a.run_id = c.run_id AND a.commit_sha = q.wanted_commit
                WHERE c.run_id = ?
                """,
                (str(run_id),),
            ).fetchone()
        if row is None:
            return None
        folder = self._copies / row["project_id"]
        judged = row["judgement_json"]
        return SavedRequest(
            folder=folder,
            base=row["default_branch"],
            state=row["state"],
            wanted=row["wanted_commit"],
            judgement=None if judged is None else Judgement.model_validate_json(judged),
            may_fix_conflict=row["conflict_fix"] == "ready",
            is_merging=row["merge"] == "sending",
        )
