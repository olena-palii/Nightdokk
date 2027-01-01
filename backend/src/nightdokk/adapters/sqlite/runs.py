import json
import sqlite3
from collections.abc import Generator
from contextlib import contextmanager
from uuid import UUID

from pydantic import TypeAdapter

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import FACTS, head_facts, row_to_run
from nightdokk.adapters.sqlite.sessions import SESSION_COLUMNS, row_to_session
from nightdokk.core.models import InputRequestedPayload, TruncatedPayload
from nightdokk.core.ports import RunRecords, TokenCounts
from nightdokk.core.run_query import RunQuery
from nightdokk.core.run_requests import RunPullRequest
from nightdokk.core.run_stages import RunFacts

_HEADS = """
    WITH heads AS (
        SELECT id, project_id, created_at, 'workflow' AS kind FROM orchestrator_runs
        UNION ALL
        SELECT id, project_id, created_at, 'session' AS kind
        FROM sessions WHERE orchestrator_run_id IS NULL
    ),
    cursor AS (SELECT created_at, id FROM heads WHERE id = :before)
    SELECT id FROM heads
    WHERE (:project_id IS NULL OR project_id = :project_id)
      AND (:kind IS NULL OR kind = :kind)
      AND (NOT :asking OR id IN (
          SELECT COALESCE(orchestrator_run_id, id) FROM sessions
          WHERE question_id IS NOT NULL AND archived_at IS NULL
      ))
      AND (:before IS NULL OR EXISTS (
          SELECT 1 FROM cursor
          WHERE heads.created_at < cursor.created_at
             OR (heads.created_at = cursor.created_at AND heads.id < cursor.id)
      ))
    ORDER BY created_at DESC, id DESC
    LIMIT :limit
"""

_STEPS = f"""
    SELECT {SESSION_COLUMNS} FROM sessions
    WHERE (orchestrator_run_id IS NULL AND id IN (SELECT value FROM json_each(:ids)))
       OR orchestrator_run_id IN (SELECT value FROM json_each(:ids))
    ORDER BY rowid
"""  # noqa: S608

_PULL_REQUESTS = """
    SELECT c.run_id, q.wanted_commit AS "commit", q.number, q.url, NULLIF(q.state, 'none') AS state,
        q.judgement_json AS judgement, q.read_at, q.problem, q.problem_message AS message,
        CASE WHEN a.state IS NOT NULL
            THEN json_object('state', a.state, 'message', a.message) END AS merge
    FROM run_copies AS c LEFT JOIN run_pull_requests AS q ON q.run_id = c.run_id
        LEFT JOIN run_approvals AS a ON a.run_id = c.run_id AND a.commit_sha = q.wanted_commit
    WHERE c.run_id IN (SELECT value FROM json_each(:ids))
"""

_USAGE = """
    SELECT session_id, SUM(input_tokens), SUM(output_tokens),
        SUM(cache_read_tokens), SUM(cache_write_tokens)
    FROM token_usage
    WHERE session_id IN (SELECT value FROM json_each(:sessions))
    GROUP BY session_id
"""

_MODELS = """
    SELECT DISTINCT session_id, model FROM token_usage
    WHERE model IS NOT NULL AND session_id IN (SELECT value FROM json_each(:sessions))
    ORDER BY model
"""

_TAGS = """
    SELECT run_id, tag FROM run_tags
    WHERE run_id IN (SELECT value FROM json_each(:ids))
    ORDER BY tag
"""

_QUESTIONS = """
    SELECT s.id, e.payload_json FROM sessions AS s
    JOIN events AS e ON e.id = s.question_id
    WHERE s.id IN (SELECT value FROM json_each(:sessions))
"""


def _facts(conn: sqlite3.Connection, workflows: list[str]) -> dict[UUID, RunFacts]:
    found = {
        str(row["run_id"]): head_facts(row)
        for row in conn.execute(FACTS, {"ids": json.dumps(workflows)})
    }
    return {UUID(run_id): found.get(run_id, RunFacts(head=None)) for run_id in workflows}


def _pull_requests(conn: sqlite3.Connection, ids: str) -> dict[UUID, RunPullRequest]:
    found: dict[UUID, RunPullRequest] = {}
    for row in conn.execute(_PULL_REQUESTS, {"ids": ids}):
        values = dict(row)
        run_id = UUID(str(values.pop("run_id")))
        for name in ("judgement", "merge"):
            values[name] = None if values[name] is None else json.loads(str(values[name]))
        found[run_id] = RunPullRequest.model_validate_json(json.dumps(values))
    return found


@contextmanager
def _snapshot(conn: sqlite3.Connection) -> Generator[None]:
    if conn.in_transaction:
        yield
        return
    conn.execute("BEGIN")
    try:
        yield
    finally:
        conn.rollback()


TOO_LONG = "This question is too long to show."
_QUESTION_PAYLOAD = TypeAdapter(InputRequestedPayload | TruncatedPayload)


def _questions(conn: sqlite3.Connection, sessions: list[str]) -> dict[UUID, str]:
    prompts: dict[UUID, str] = {}
    for row in conn.execute(_QUESTIONS, {"sessions": json.dumps(sessions)}):
        payload = _QUESTION_PAYLOAD.validate_json(row[1])
        prompts[UUID(str(row[0]))] = (
            TOO_LONG if isinstance(payload, TruncatedPayload) else payload.prompt
        )
    return prompts


def _records(conn: sqlite3.Connection, ids: list[str]) -> RunRecords:
    listed = json.dumps(ids)
    workflows = conn.execute(
        "SELECT * FROM orchestrator_runs WHERE id IN (SELECT value FROM json_each(:ids))",
        {"ids": listed},
    ).fetchall()
    runs = [row_to_run(row) for row in workflows]
    sessions = [row_to_session(row) for row in conn.execute(_STEPS, {"ids": listed})]
    usage = conn.execute(_USAGE, {"sessions": json.dumps([str(s.id) for s in sessions])})
    models: dict[UUID, list[str]] = {}
    for row in conn.execute(_MODELS, {"sessions": json.dumps([str(s.id) for s in sessions])}):
        models.setdefault(UUID(str(row[0])), []).append(str(row[1]))
    tags: dict[UUID, list[str]] = {}
    for row in conn.execute(_TAGS, {"ids": listed}):
        tags.setdefault(UUID(str(row[0])), []).append(str(row[1]))
    return RunRecords(
        sessions=sessions,
        workflows=runs,
        facts=_facts(conn, [str(run.id) for run in runs]),
        questions=_questions(conn, [str(s.id) for s in sessions]),
        pull_requests=_pull_requests(conn, listed),
        models={session_id: tuple(names) for session_id, names in models.items()},
        tags={run_id: tuple(names) for run_id, names in tags.items()},
        usage={
            UUID(str(row[0])): TokenCounts(int(row[1]), int(row[2]), int(row[3]), int(row[4]))
            for row in usage
        },
    )


class SqliteRunRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def list_run_records(self, query: RunQuery) -> RunRecords:
        parameters = {
            "project_id": None if query.project_id is None else str(query.project_id),
            "kind": query.kind,
            "asking": query.asking,
            "before": None if query.before is None else str(query.before),
            "limit": query.limit,
        }
        with self._database.connect() as conn, _snapshot(conn):
            if query.before is not None:
                found = conn.execute(
                    "SELECT 1 FROM orchestrator_runs WHERE id = :before "
                    "UNION ALL SELECT 1 FROM sessions "
                    "WHERE id = :before AND orchestrator_run_id IS NULL",
                    parameters,
                ).fetchone()
                if found is None:
                    raise LookupError(f"Run not found: {query.before}")
            ids = [str(row[0]) for row in conn.execute(_HEADS, parameters)]
            return _records(conn, ids)

    def get_run_records(self, run_id: UUID) -> RunRecords:
        with self._database.connect() as conn, _snapshot(conn):
            return _records(conn, [str(run_id)])
