from datetime import datetime
from sqlite3 import Connection
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database

_HAS_NO_ANSWER = """
    SELECT 1 FROM run_pull_requests AS q JOIN orchestrator_runs AS r ON r.id = q.run_id
    WHERE q.run_id = :run AND q.published_commit = :commit AND q.wanted_commit = :commit
      AND q.state = 'open' AND r.state IN ('running', 'waiting_input')
      AND json_extract(q.judgement_json, '$.verdict') IN ('broken', 'no_checks', 'silent')
"""


def _forget_refusal(conn: Connection, run_id: UUID) -> bool:
    conn.execute("DELETE FROM run_approvals WHERE run_id = ? AND state = 'refused'", (str(run_id),))
    return True


class SqliteRequestAnswersRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def continue_without_checks(self, run_id: UUID, commit: str) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                f"""
                UPDATE run_commits SET unchecked = 1, checks_passed = NULL
                WHERE run_id = :run AND commit_sha = :commit AND EXISTS ({_HAS_NO_ANSWER})
                """,  # noqa: S608
                {"run": str(run_id), "commit": commit},
            )
            return done.rowcount == 1 and _forget_refusal(conn, run_id)

    def check_again(self, run_id: UUID, commit: str) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                f"""
                UPDATE run_pull_requests SET recheck = COALESCE(recheck, 'wanted')
                WHERE run_id = :run AND EXISTS ({_HAS_NO_ANSWER}) AND NOT EXISTS (
                    SELECT 1 FROM run_approvals
                    WHERE run_id = :run AND state IN ('wanted', 'sending')
                )
                """,  # noqa: S608
                {"run": str(run_id), "commit": commit},
            )
            return done.rowcount == 1 and _forget_refusal(conn, run_id)

    def approve(self, run_id: UUID, commit: str, at: datetime) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                """
                INSERT INTO run_approvals (run_id, commit_sha, approved_by, approved_at, state)
                SELECT q.run_id, q.wanted_commit, 'owner', :at, 'wanted'
                FROM run_pull_requests AS q
                JOIN orchestrator_runs AS r ON r.id = q.run_id
                JOIN run_commits AS c ON c.run_id = q.run_id AND c.commit_sha = q.wanted_commit
                WHERE q.run_id = :run AND q.wanted_commit = :commit
                  AND q.published_commit = :commit AND q.state = 'open'
                  AND q.recheck IS NULL AND q.conflict_fix IS NULL
                  AND r.state = 'waiting_input' AND (c.checks_passed = 1 OR c.unchecked = 1)
                  AND json_extract(q.judgement_json, '$.conflict') = 0
                  AND NOT EXISTS (
                    SELECT 1 FROM run_comments AS n
                    WHERE n.run_id = q.run_id AND n.state IN ('open', 'told')
                  )
                ON CONFLICT (run_id) DO UPDATE SET
                    commit_sha = excluded.commit_sha,
                    approved_at = excluded.approved_at,
                    message = NULL,
                    state = CASE
                        WHEN run_approvals.state = 'sending'
                          AND run_approvals.commit_sha = excluded.commit_sha
                        THEN 'sending' ELSE 'wanted' END
                """,
                {"run": str(run_id), "commit": commit, "at": at.isoformat()},
            )
            return done.rowcount == 1

    def fix_conflict(self, run_id: UUID, commit: str) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                """
                UPDATE run_pull_requests SET conflict_fix = COALESCE(conflict_fix, 'wanted')
                WHERE run_id = ? AND wanted_commit = ? AND state = 'open'
                  AND json_extract(judgement_json, '$.conflict') = 1
                  AND run_id IN (SELECT id FROM orchestrator_runs WHERE state = 'waiting_input')
                """,
                (str(run_id), commit),
            )
            return done.rowcount == 1
