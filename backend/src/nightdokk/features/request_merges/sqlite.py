from datetime import datetime
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.pull_request_checks import PullRequestReading, PullRequestState
from nightdokk.features.request_merges.models import Approval


class SqliteRequestMergesRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def approvals(self) -> list[Approval]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT a.run_id, a.commit_sha, q.number, q.url, q.waiting_since, c.unchecked
                FROM run_approvals AS a
                JOIN run_pull_requests AS q ON q.run_id = a.run_id
                JOIN orchestrator_runs AS r ON r.id = a.run_id
                JOIN run_commits AS c ON c.run_id = a.run_id AND c.commit_sha = a.commit_sha
                WHERE (
                    a.state IN ('wanted', 'sending') AND q.state = 'open'
                    AND q.recheck IS NULL AND r.state = 'waiting_input'
                    AND q.published_commit = a.commit_sha AND q.wanted_commit = a.commit_sha
                  ) OR (a.state = 'sending' AND q.state = 'merged')
                ORDER BY a.approved_at, a.run_id
                """
            ).fetchall()
        return [
            Approval(
                run_id=UUID(row["run_id"]),
                commit=row["commit_sha"],
                number=row["number"],
                url=row["url"],
                waiting_since=datetime.fromisoformat(row["waiting_since"]),
                without_checks=row["unchecked"] == 1,
            )
            for row in rows
        ]

    def save_sending(self, approval: Approval) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                """
                UPDATE run_approvals SET state = 'sending', message = NULL
                WHERE run_id = :run AND commit_sha = :commit AND state IN ('wanted', 'sending')
                  AND EXISTS (
                    SELECT 1 FROM run_pull_requests AS q
                    JOIN orchestrator_runs AS r ON r.id = q.run_id
                    WHERE q.run_id = :run AND q.wanted_commit = :commit AND q.state = 'open'
                      AND q.recheck IS NULL AND r.state = 'waiting_input'
                  )
                  AND NOT EXISTS (
                    SELECT 1 FROM run_comments
                    WHERE run_id = :run AND state IN ('open', 'told')
                  )
                """,
                {"run": str(approval.run_id), "commit": approval.commit},
            )
            return done.rowcount == 1

    def save_merged(self, approval: Approval, merged_as: str) -> None:
        self._end(approval, PullRequestState.MERGED, merged_as, None)

    def save_ended(self, approval: Approval, reading: PullRequestReading) -> None:
        other = reading.state == PullRequestState.MERGED and reading.head != approval.commit
        message = "GitHub merged another commit than the approved one" if other else None
        self._end(approval, reading.state, reading.merged_as, message)

    def _end(
        self,
        approval: Approval,
        state: PullRequestState,
        merged_as: str | None,
        message: str | None,
    ) -> None:
        run_id = str(approval.run_id)
        with self._database.write() as conn:
            if self._is_reopening(run_id):
                return
            conn.execute(
                """
                UPDATE run_approvals SET state = ?, merged_commit = ?, message = ?
                WHERE run_id = ?
                """,
                (
                    "merged" if state == PullRequestState.MERGED else "refused",
                    merged_as,
                    message,
                    run_id,
                ),
            )
            conn.execute(
                """
                UPDATE run_pull_requests
                SET state = ?, problem = NULL, problem_message = NULL WHERE run_id = ?
                """,
                (state, run_id),
            )

    def _is_reopening(self, run_id: str) -> bool:
        with self._database.connect() as conn:
            found = conn.execute(
                "SELECT 1 FROM run_pull_requests WHERE run_id = ? AND recheck = 'reopening'",
                (run_id,),
            )
            return found.fetchone() is not None

    def save_not_sent(self, approval: Approval) -> None:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE run_approvals SET state = 'wanted', message = NULL "
                "WHERE run_id = ? AND commit_sha = ? AND state IN ('wanted', 'sending')",
                (str(approval.run_id), approval.commit),
            )

    def end(self, approval: Approval, reason: str | None) -> None:
        run_id = str(approval.run_id)
        with self._database.write() as conn:
            if reason is None:
                conn.execute("DELETE FROM run_approvals WHERE run_id = ?", (run_id,))
            else:
                self.save_refused(approval, reason)
            conn.execute("UPDATE run_pull_requests SET read_at = NULL WHERE run_id = ?", (run_id,))

    def save_refused(self, approval: Approval, message: str) -> None:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE run_approvals SET state = 'refused', message = ? WHERE run_id = ?",
                (message, str(approval.run_id)),
            )

    def save_waiting(self, run_id: UUID, message: str) -> None:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE run_approvals SET message = ? WHERE run_id = ?", (message, str(run_id))
            )
