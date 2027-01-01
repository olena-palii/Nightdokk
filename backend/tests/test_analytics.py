from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import NOW, FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import Session
from nightdokk.core.ports import TokenCounts, UsageRecord
from nightdokk.core.state_machine import SessionState, transition
from nightdokk.features.analytics import feature as analytics
from support import GIT, session_like


def test_tag_analytics(stored_session: tuple[Database, Session]) -> None:
    db, first = stored_session
    repository = SqliteSessionRepository(db)
    usage = SqliteTokenUsageRepository(db)
    running = transition(transition(first.state, SessionState.PROVISIONING), SessionState.RUNNING)
    repository.update_session(
        session_like(
            first,
            state=transition(running, SessionState.COMPLETED),
            started_at=NOW,
            finished_at=NOW + timedelta(seconds=10),
        )
    )
    identifier = uuid4()
    repository.create_session(
        session_like(
            first,
            id=identifier,
            branch_name=f"nightdokk/{identifier}",
            state=transition(running, SessionState.FAILED),
            started_at=NOW,
            finished_at=NOW + timedelta(seconds=20),
        ),
        ("before", "after"),
    )
    usage.record_usage(UsageRecord(first.id, "codex", "default", "x", TokenCounts(10, 4), NOW))
    usage.record_usage(
        UsageRecord(first.id, "codex", "default", "x", TokenCounts(4, 2), NOW, ("next", ""))
    )
    usage.record_usage(UsageRecord(identifier, "codex", "default", "y", TokenCounts(20, 10), NOW))

    app = FastAPI()
    analytics.install(app, db)
    with TestClient(app) as client:
        endpoint = "/api/analytics/tags"
        assert client.get(endpoint).json() == ["after", "before"]
        assert client.get(endpoint, params={"tags": ""}).json() == []
        response = client.get(endpoint, params={"tags": "before,after,unknown,before"})
        assert response.status_code == 200
        before, after, unknown = response.json()
        assert before == {
            "tag": "before",
            "session_count": 2,
            "completion_rate": 0.5,
            "median_duration_seconds": 15,
            "median_input_tokens": 17,
            "median_output_tokens": 8,
            "total_input_tokens": 34,
            "total_output_tokens": 16,
            "snapshot_ids": [str(first.snapshot_id)],
        }
        assert after["tag"] == "after"
        assert after["session_count"] == 1
        assert after["completion_rate"] == 0
        assert after["median_duration_seconds"] == 20
        assert unknown == {
            "tag": "unknown",
            "session_count": 0,
            "completion_rate": None,
            "median_duration_seconds": None,
            "median_input_tokens": None,
            "median_output_tokens": None,
            "total_input_tokens": 0,
            "total_output_tokens": 0,
            "snapshot_ids": [],
        }


def test_the_control_plane_serves_tag_analytics(tmp_path: Path) -> None:
    app = build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(tmp_path / "test.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=FakeExecutionNode(),
            providers={"codex": FakeProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )
    with TestClient(app) as client:
        assert client.get("/api/analytics/tags").json() == []
