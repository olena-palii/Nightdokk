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
        url=row["url"],
        folder=folder,
        base=row["default_branch"],
        waiting_since=datetime.fromisoformat(row["waiting_since"]),
        judgement=None if judged is None else Judgement.model_validate_json(judged),
        read_at=None if read_at is None else datetime.fromisoformat(read_at),
        recheck=row["recheck"],
        was_rerun=row["rerun_commit"] == row["published_commit"],
        fixes_conflict=row["conflict_fix"] == "wanted",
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
                WHERE q.state = 'open' AND q.waiting_since IS NOT NULL
                  AND (
                    q.recheck = 'reopening'
                    OR (
                      q.published_commit = q.wanted_commit
                      AND r.state IN ('running', 'paused_limit', 'waiting_input')
                    )
                  )
                ORDER BY r.created_at, r.id
                """
            ).fetchall()
        return [_published(row, self._copies / row["project_id"]) for row in rows]

    def save_judgement(self, judged: Published) -> None:
        judgement, read_at = judged.judgement, judged.read_at
        if judgement is None or read_at is None:
            raise ValueError("Only a pull request that was read has a judgement")
        ended = judgement.verdict in (Verdict.CLOSED, Verdict.MERGED)
        with self._database.write() as conn:
            if judgement.verdict == Verdict.PASSED:
                conn.execute(
                    """
                    DELETE FROM run_approvals WHERE run_id = :run AND state = 'refused' AND EXISTS (
                        SELECT 1 FROM run_pull_requests WHERE run_id = :run
                          AND json_extract(judgement_json, '$.verdict') != 'passed'
                    )
                    """,
                    {"run": str(judged.run_id)},
                )
            conn.execute(
                """
                UPDATE run_pull_requests
                SET judgement_json = ?, read_at = ?, waiting_since = ?, state = ?,
                    recheck = NULL,
                    conflict_fix = CASE WHEN ? THEN conflict_fix END,
                    problem = NULL, problem_message = NULL
                WHERE run_id = ? AND state = 'open' AND recheck IS ?
                  AND (wanted_commit = ? OR recheck = 'reopening')
                """,
                (
                    judgement.model_dump_json(),
                    read_at.isoformat(),
                    judged.waiting_since.isoformat(),
                    judgement.verdict if ended else "open",
                    judgement.conflict or judgement.verdict == Verdict.WAITING,
                    str(judged.run_id),
                    judged.recheck,
                    judged.commit,
                ),
            )
            if judgement.verdict in (Verdict.PASSED, Verdict.FAILED):
                conn.execute(
                    "UPDATE run_commits SET checks_passed = ? WHERE run_id = ? AND commit_sha = ?",
                    (
                        int(judgement.verdict == Verdict.PASSED),
                        str(judged.run_id),
                        judged.commit,
                    ),
                )

    def want_recheck(self, published: Published, judgement: Judgement) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests
                SET recheck = 'wanted', rerun_commit = wanted_commit, judgement_json = ?
                WHERE run_id = ? AND wanted_commit = ? AND recheck IS NULL
                """,
                (judgement.model_dump_json(), str(published.run_id), published.commit),
            )
            conn.execute(
                "DELETE FROM run_approvals WHERE run_id = ? AND state = 'refused'",
                (str(published.run_id),),
            )

    def save_reopening(self, published: Published) -> bool:
        with self._database.write() as conn:
            done = conn.execute(
                """
                UPDATE run_pull_requests SET recheck = 'reopening'
                WHERE run_id = :run AND (
                    recheck = 'reopening'
                    OR (recheck = 'wanted' AND wanted_commit = :commit AND EXISTS (
                        SELECT 1 FROM orchestrator_runs WHERE id = :run
                          AND state IN ('running', 'paused_limit', 'waiting_input')
                    ))
                )
                """,
                {"run": str(published.run_id), "commit": published.commit},
            )
            return done.rowcount == 1

    def save_started_again(self, published: Published, at: datetime) -> None:
        waiting = Judgement(verdict=Verdict.WAITING).model_dump_json()
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests
                SET recheck = NULL, waiting_since = ?, read_at = ?, judgement_json = ?,
                    problem = NULL, problem_message = NULL
                WHERE run_id = ?
                """,
                (at.isoformat(), at.isoformat(), waiting, str(published.run_id)),
            )

    def save_base_fetched(self, run_id: UUID) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                UPDATE run_pull_requests SET conflict_fix = 'ready'
                WHERE run_id = ? AND conflict_fix = 'wanted'
                """,
                (str(run_id),),
            )

    def save_problem(self, run_id: UUID, commit: str, exc: RemoteError | VcsError) -> None:
        save_remote_problem(self._database, run_id, commit, exc)
