import json
import sqlite3
from datetime import timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from demo.fakes import NOW
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.sessions import (
    SqliteArtifactRepository,
    SqliteEventRepository,
    SqliteSessionRepository,
)
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository, SqliteTokenUsageRepository
from nightdokk.core.models import (
    Artifact,
    BranchFetchDone,
    LimitWindow,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    PausedLimitInfo,
    Session,
)
from nightdokk.core.ports import TokenCounts, UsageRecord
from nightdokk.core.state_machine import InvalidTransitionError, SessionState, transition
from support import create_session, session_like


def test_session_round_trip_and_tag_filter(stored_session: tuple[Database, Session]) -> None:
    db, session = stored_session
    repo = SqliteSessionRepository(db)
    assert repo.get_session(session.id) == session
    assert repo.list_sessions(project_id=session.project_id, tag="before") == [session]
    assert repo.list_sessions(tag="after") == []
    state = transition(session.state, SessionState.PROVISIONING)
    state = transition(state, SessionState.RUNNING)
    state = transition(state, SessionState.PAUSED_LIMIT)
    paused = session_like(
        session, state=state, paused_limit=PausedLimitInfo(resume_at=NOW + timedelta(hours=1))
    )
    repo.update_session(paused)
    assert repo.list_sessions(state=SessionState.QUEUED) == []
    assert repo.list_sessions(state=SessionState.PAUSED_LIMIT, tag="before") == [paused]


def test_illegal_session_update_is_rejected_and_never_stored(
    stored_session: tuple[Database, Session],
) -> None:
    db, session = stored_session
    repo = SqliteSessionRepository(db)
    illegal_updates: list[dict[str, object]] = [
        {"state": SessionState.PAUSED_LIMIT},
        {"paused_limit": PausedLimitInfo(resume_at=NOW)},
        {"state": "no_such_state"},
        {"branch_name": "feature/wrong"},
        {"stream_line_offset": -1},
        {"branch_fetch": BranchFetchDone(kind="fetched", at=NOW)},
        {"no_such_field": 1},
    ]
    for update in illegal_updates:
        with pytest.raises((ValidationError, InvalidTransitionError)):
            repo.update_session(session.validated_copy(**update))
    assert repo.get_session(session.id) == session


def test_a_copy_of_a_session_cannot_skip_its_lifecycle(
    stored_session: tuple[Database, Session],
) -> None:
    _, session = stored_session
    with pytest.raises(InvalidTransitionError):
        session.validated_copy(state=SessionState.COMPLETED)
    moved = session.validated_copy(state=SessionState.PROVISIONING)
    assert moved.validated_copy(title="Renamed").state == SessionState.PROVISIONING


def test_event_limit_counts_utf8_bytes(stored_session: tuple[Database, Session]) -> None:
    db, session = stored_session
    repo = SqliteEventRepository(db)
    payload = json.dumps("é" * 4095, ensure_ascii=False)
    first = repo.append_event(session.id, "tool_call", payload, NOW)
    second = repo.append_event(session.id, "tool_call", payload.replace('"', 'é"', 1), NOW)
    assert first.payload_json == payload
    assert json.loads(second.payload_json)["truncated"] is True
    assert repo.list_events(session.id, after_id=first.id) == [second]
    assert repo.count_events(session.id) == 2
    assert repo.count_events(uuid4()) == 0


def test_limit_upsert(stored_session: tuple[Database, Session]) -> None:
    db, _ = stored_session
    repo = SqliteLimitRepository(db)
    original = LimitWindow(
        provider="codex",
        account_id="default",
        window_kind="5h",
        remaining_pct=80,
        source="provider_telemetry",
        updated_at=NOW,
    )
    updated = original.validated_copy(remaining_pct=40.0)
    repo.upsert_limit(original)
    repo.upsert_limit(updated)
    assert repo.list_limits() == [updated]


@pytest.mark.parametrize("earlier", [timedelta(), timedelta(milliseconds=400)])
def test_limits_within_one_second_are_ordered_by_time(
    stored_session: tuple[Database, Session], earlier: timedelta
) -> None:
    repo = SqliteLimitRepository(stored_session[0])
    answer = LimitWindow(
        provider="claude",
        account_id="default",
        window_kind="5h",
        remaining_pct=80.0,
        source="provider_telemetry",
        updated_at=NOW + earlier,
    )
    later = answer.updated_at + timedelta(milliseconds=500)
    refusal = answer.validated_copy(remaining_pct=0.0, source="rate_limit_signal", updated_at=later)
    repo.upsert_limit(refusal)
    repo.replace_telemetry("claude", answer.updated_at, [answer])
    assert repo.list_limits() == [refusal]

    newer = answer.validated_copy(window_kind="7d", updated_at=later)
    repo.upsert_limit(newer)
    repo.replace_telemetry("claude", answer.updated_at, [])
    assert repo.list_limits() == [refusal, newer]
    repo.replace_telemetry("claude", later + timedelta(milliseconds=1), [])
    assert repo.list_limits() == [refusal]


def test_token_aggregation_and_artifact_round_trip(
    stored_session: tuple[Database, Session],
) -> None:
    db, session = stored_session
    usage = SqliteTokenUsageRepository(db)
    usage.record_usage(
        UsageRecord(session.id, "codex", "default", "x", TokenCounts(5, 2, 1, 3), NOW)
    )
    usage.record_usage(
        UsageRecord(session.id, "codex", "default", "x", TokenCounts(7, 4, 2, 1), NOW, ("next", ""))
    )
    usage.record_usage(
        UsageRecord(session.id, "codex", "default", "y", TokenCounts(1, 0), NOW, ("other", ""))
    )
    assert usage.usage_by_model(session.id) == {
        "x": TokenCounts(12, 6, 3, 4),
        "y": TokenCounts(1, 0),
    }
    artifacts = SqliteArtifactRepository(db)
    artifact = Artifact(
        id=uuid4(),
        session_id=session.id,
        direction="agent_output",
        relative_path="report.txt",
        mime_type="text/plain",
        size_bytes=5,
        created_at=NOW,
    )
    artifacts.add_artifact(artifact)
    assert artifacts.list_artifacts(session.id) == [artifact]


def _saved_before_the_update(db: Database, session_id: UUID) -> int:
    with db.connect() as conn, conn:
        identifier = conn.execute(
            "INSERT INTO token_usage (session_id, provider, model, input_tokens, output_tokens, "
            "recorded_at) VALUES (?, 'codex', 'x', 5, 2, ?)",
            (str(session_id), NOW.isoformat()),
        ).lastrowid
    assert identifier is not None
    return identifier


def test_upgrade_preserves_and_aggregates_token_usage(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    migration = (
        Path(__file__).resolve().parents[1]
        / "src/nightdokk/adapters/sqlite/migrations/001_initial.sql"
    )
    with db.connect() as conn, conn:
        conn.executescript(migration.read_text(encoding="utf-8"))
        conn.execute(
            "CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)"
        )
        conn.execute(
            "INSERT INTO schema_migrations VALUES (?, ?)", (migration.name, NOW.isoformat())
        )
    with db.connect() as conn, conn:
        conn.execute(
            "ALTER TABLE sessions ADD COLUMN stream_line_offset INTEGER NOT NULL DEFAULT 0"
        )
        conn.execute("ALTER TABLE sessions ADD COLUMN needs_graphics INTEGER NOT NULL DEFAULT 0")
        conn.execute("ALTER TABLE sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0")
        conn.execute("ALTER TABLE sessions ADD COLUMN branch_fetch_json TEXT")
        conn.execute("ALTER TABLE sessions ADD COLUMN stop_kind TEXT")
        conn.execute("ALTER TABLE sessions ADD COLUMN stop_acknowledged INTEGER NOT NULL DEFAULT 0")
        conn.execute("ALTER TABLE sessions ADD COLUMN stop_count INTEGER NOT NULL DEFAULT 0")
        conn.execute("ALTER TABLE sessions ADD COLUMN last_activity_at TEXT")
        conn.execute("ALTER TABLE sessions ADD COLUMN open_tool_calls INTEGER NOT NULL DEFAULT 0")
        conn.execute("ALTER TABLE sessions ADD COLUMN recovery_json TEXT NOT NULL DEFAULT '{}'")
        conn.execute("ALTER TABLE sessions ADD COLUMN question_id INTEGER")
        conn.execute("ALTER TABLE sessions ADD COLUMN archived_at TEXT")
        conn.execute("CREATE TABLE run_tags (run_id TEXT, tag TEXT)")
    session = create_session(db, tmp_path)
    with db.connect() as conn, conn:
        conn.execute("DROP TABLE run_tags")
        conn.execute("ALTER TABLE sessions DROP COLUMN stream_line_offset")
        conn.execute("ALTER TABLE sessions DROP COLUMN needs_graphics")
        conn.execute("ALTER TABLE sessions DROP COLUMN pinned")
        conn.execute("ALTER TABLE sessions DROP COLUMN branch_fetch_json")
        conn.execute("ALTER TABLE sessions DROP COLUMN stop_kind")
        conn.execute("ALTER TABLE sessions DROP COLUMN stop_acknowledged")
        conn.execute("ALTER TABLE sessions DROP COLUMN stop_count")
        conn.execute("ALTER TABLE sessions DROP COLUMN last_activity_at")
        conn.execute("ALTER TABLE sessions DROP COLUMN open_tool_calls")
        conn.execute("ALTER TABLE sessions DROP COLUMN recovery_json")
        conn.execute("ALTER TABLE sessions DROP COLUMN question_id")
        conn.execute("ALTER TABLE sessions DROP COLUMN archived_at")
    usage = SqliteTokenUsageRepository(db)
    original_id = _saved_before_the_update(db, session.id)
    assert "002_nullable_token_usage_model.sql" in db.migrate()
    migrated = SqliteSessionRepository(db).get_session(session.id)
    assert migrated.needs_graphics is False
    assert migrated.pinned is False
    unknown = usage.record_usage(
        UsageRecord(session.id, "codex", "default", None, TokenCounts(1, 2), NOW, ("first", ""))
    )
    usage.record_usage(
        UsageRecord(session.id, "codex", "default", None, TokenCounts(2, 4), NOW, ("next", ""))
    )
    assert unknown is not None and unknown.model is None and unknown.id > original_id
    assert usage.usage_by_model(session.id) == {"x": TokenCounts(5, 2), None: TokenCounts(3, 6)}
    with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
        usage.record_usage(UsageRecord(uuid4(), "codex", "default", None, TokenCounts(1, 1), NOW))
    with db.connect() as conn, conn:
        conn.execute("DELETE FROM sessions WHERE id = ?", (str(session.id),))
    assert usage.usage_by_model(session.id) == {}


def test_two_steps_of_one_run_can_share_a_tag(stored_session: tuple[Database, Session]) -> None:
    db, session = stored_session
    run = OrchestratorRun(
        id=uuid4(),
        project_id=session.project_id,
        node_id=session.node_id,
        snapshot_id=session.snapshot_id,
        name="run",
        current_step_id="one",
        state=OrchestratorRunState.RUNNING,
        created_at=NOW,
        updated_at=NOW,
    )
    SqliteOrchestratorRepository(db).create_run(run)
    repo = SqliteSessionRepository(db)
    steps = [
        session.validated_copy(
            id=uuid4(),
            branch_name=f"nightdokk/{run.id}",
            orchestrator=OrchestratorLink(run_id=run.id, step_id=step),
        )
        for step in ("one", "two")
    ]

    for step in steps:
        repo.create_session(step, ("shared", "shared"))

    assert {found.id for found in repo.list_sessions(tag="shared")} == {s.id for s in steps}
    with db.connect() as conn:
        rows = conn.execute("SELECT tag FROM run_tags WHERE run_id = ?", (str(run.id),)).fetchall()
    assert [row[0] for row in rows] == ["shared"]
