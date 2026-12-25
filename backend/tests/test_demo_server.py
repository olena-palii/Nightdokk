from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient

from demo.server import build_demo
from support import GIT


def test_the_demo_starts_a_run_from_a_task(tmp_path: Path) -> None:
    with TestClient(build_demo(Path(GIT), tmp_path)) as client:
        created = client.post("/api/runs", json={"task": "Add a note", "tags": ["demo"]})
        assert created.status_code == 201, created.text
        listed = client.get("/api/runs", params={"kind": "workflow"}).json()
    assert [(run["id"], run["tags"]) for run in listed] == [(created.json()["id"], ["demo"])]


def test_the_demo_tells_the_real_time_so_a_new_link_has_not_expired(tmp_path: Path) -> None:
    before = datetime.now(UTC)
    with TestClient(build_demo(Path(GIT), tmp_path)) as client:
        run = client.post("/api/runs", json={"task": "Add a note"}).json()
    assert before <= datetime.fromisoformat(run["created_at"]) <= datetime.now(UTC)
