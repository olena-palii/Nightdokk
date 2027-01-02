import json
import sqlite3
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SESSION_COLUMNS, row_to_session
from nightdokk.core.models import (
    OrchestratorRun,
    Session,
)
from nightdokk.core.run_returns import RunReturn
from nightdokk.core.run_stages import RunFacts

FACTS = """
    SELECT h.run_id, h.commit_sha, c.handed_over, c.checks_passed, c.unchecked, c.reviewed
    FROM run_heads AS h
    JOIN run_commits AS c ON c.run_id = h.run_id AND c.commit_sha = h.commit_sha
    WHERE h.run_id IN (SELECT value FROM json_each(:ids))
"""


def head_facts(row: sqlite3.Row) -> RunFacts:
    head = str(row["commit_sha"])
    verdict = row["checks_passed"]
    return RunFacts(
        head=head,
        handed_over=frozenset({head}) if row["handed_over"] else frozenset(),
        checks_passed={} if verdict is None else {head: bool(verdict)},
        unchecked=frozenset({head}) if row["unchecked"] else frozenset(),
        reviewed=frozenset({head}) if row["reviewed"] else frozenset(),
    )


def run_values(run: OrchestratorRun) -> dict[str, object]:
    values: dict[str, object] = run.model_dump(mode="json", exclude={"failure"})
    values["failure_json"] = run.failure.model_dump_json() if run.failure else None
    return values


def row_to_run(row: sqlite3.Row) -> OrchestratorRun:
    values: dict[str, object] = dict(row)
    failure = values.pop("failure_json")
    if failure is not None:
        values["failure"] = json.loads(str(failure))
    return OrchestratorRun.model_validate_json(json.dumps(values))


_STEP_SESSIONS = f"""
    SELECT {SESSION_COLUMNS} FROM sessions WHERE orchestrator_run_id = ? ORDER BY rowid
"""  # noqa: S608


def _row_to_return(row: sqlite3.Row) -> RunReturn:
    values = {**dict(row), "new_agent": row["new_agent"] == 1}
    return RunReturn.model_validate_json(json.dumps(values))


class SqliteOrchestratorRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def create_run(self, run: OrchestratorRun, tags: tuple[str, ...] = ()) -> None:
        with self._database.write() as conn:
            conn.executemany(
                "INSERT OR IGNORE INTO run_tags (run_id, tag) VALUES (?, ?)",
                ((str(run.id), tag) for tag in tags),
            )
            conn.execute(
                """INSERT INTO orchestrator_runs
                   (id, project_id, node_id, snapshot_id, name, current_step_id, state,
                    failure_json, source_ref, created_at, updated_at)
                   VALUES (:id, :project_id, :node_id, :snapshot_id, :name, :current_step_id,
                           :state, :failure_json, :source_ref, :created_at, :updated_at)""",
                run_values(run),
            )

    def get_run(self, run_id: UUID) -> OrchestratorRun:
        with self._database.connect() as conn:
            row = conn.execute(
                "SELECT * FROM orchestrator_runs WHERE id = ?", (str(run_id),)
            ).fetchone()
        if row is None:
            raise LookupError(f"Orchestrator run not found: {run_id}")
        return row_to_run(row)

    def update_run(self, run: OrchestratorRun) -> None:
        with self._database.write() as conn:
            conn.execute(
                """UPDATE orchestrator_runs SET state = :state, current_step_id = :current_step_id,
                   failure_json = :failure_json, updated_at = :updated_at WHERE id = :id""",
                run_values(run),
            )

    def list_running_runs(self) -> list[OrchestratorRun]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM orchestrator_runs WHERE state IN ('running', 'paused_limit')"
            ).fetchall()
        return [row_to_run(row) for row in rows]

    def list_waiting_runs(self) -> list[OrchestratorRun]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM orchestrator_runs WHERE state = 'waiting_input' ORDER BY rowid"
            ).fetchall()
        return [row_to_run(row) for row in rows]

    def list_queued_runs(self) -> list[OrchestratorRun]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM orchestrator_runs WHERE state = 'queued' ORDER BY rowid"
            ).fetchall()
        return [row_to_run(row) for row in rows]

    def step_sessions(self, run_id: UUID) -> list[Session]:
        with self._database.connect() as conn:
            rows = conn.execute(
                _STEP_SESSIONS,
                (str(run_id),),
            ).fetchall()
        return [row_to_session(row) for row in rows]

    def run_facts(self, run_id: UUID) -> RunFacts:
        with self._database.connect() as conn:
            row = conn.execute(FACTS, {"ids": json.dumps([str(run_id)])}).fetchone()
        return RunFacts(head=None) if row is None else head_facts(row)

    def checks_passed(self, run_id: UUID) -> dict[str, bool]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT commit_sha, COALESCE(checks_passed, unchecked) AS passed FROM run_commits
                WHERE run_id = ? AND (checks_passed IS NOT NULL OR unchecked = 1)
                """,
                (str(run_id),),
            ).fetchall()
        return {row["commit_sha"]: bool(row["passed"]) for row in rows}

    def list_returns(self, run_id: UUID) -> list[RunReturn]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM run_returns WHERE run_id = ? ORDER BY number", (str(run_id),)
            ).fetchall()
        return [_row_to_return(row) for row in rows]

    def add_return(self, returned: RunReturn) -> None:
        with self._database.write() as conn:
            conn.execute(
                """INSERT INTO run_returns
                   (run_id, number, source, commit_sha, report, session_id, new_agent,
                    created_at)
                   VALUES (:run_id, :number, :source, :commit_sha, :report, :session_id,
                           :new_agent, :created_at)""",
                returned.model_dump(mode="json"),
            )

    def record_head(self, run_id: UUID, commit: str, *, handed_over: bool) -> None:
        values = {"run_id": str(run_id), "commit": commit, "handed_over": int(handed_over)}
        with self._database.write() as conn:
            conn.execute(
                """INSERT INTO run_commits (run_id, commit_sha, handed_over)
                   VALUES (:run_id, :commit, :handed_over)
                   ON CONFLICT (run_id, commit_sha)
                   DO UPDATE SET handed_over = max(handed_over, excluded.handed_over)""",
                values,
            )
            conn.execute(
                """INSERT INTO run_heads (run_id, commit_sha) VALUES (:run_id, :commit)
                   ON CONFLICT (run_id) DO UPDATE SET commit_sha = excluded.commit_sha""",
                values,
            )
