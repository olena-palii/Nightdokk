from uuid import UUID

from nightdokk.adapters.sqlite.database import Database

_HAS_NO_ANSWER = """
    SELECT 1 FROM run_pull_requests AS q JOIN orchestrator_runs AS r ON r.id = q.run_id
    WHERE q.run_id = :run AND q.published_commit = :commit AND q.wanted_commit = :commit
      AND q.state = 'open' AND r.state IN ('running', 'waiting_input')
      AND json_extract(q.judgement_json, '$.verdict') IN ('broken', 'no_checks', 'silent')
"""


class SqliteRequestAnswersRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def continue_without_checks(self, run_id: UUID, commit: str) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                f"""
                UPDATE run_commits SET unchecked = 1
                WHERE run_id = :run AND commit_sha = :commit AND EXISTS ({_HAS_NO_ANSWER})
                """,  # noqa: S608
                {"run": str(run_id), "commit": commit},
            )
            return done.rowcount == 1

    def check_again(self, run_id: UUID, commit: str) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                f"""
                UPDATE run_pull_requests SET recheck = COALESCE(recheck, 'wanted')
                WHERE run_id = :run AND EXISTS ({_HAS_NO_ANSWER})
                """,  # noqa: S608
                {"run": str(run_id), "commit": commit},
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
