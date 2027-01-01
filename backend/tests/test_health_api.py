from pathlib import Path

from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk import __version__
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from support import GIT


def test_health_endpoint_returns_status_and_flags(tmp_path: Path) -> None:
    app = build_app(
        flags=FeatureFlags(audio_notifications=False),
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
    client = TestClient(app)

    response = client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"] == __version__
    assert body["flags"]["audio_notifications"] is False
    assert body["flags"]["yaml_orchestrator"] is True
