from pathlib import Path

from fastapi.testclient import TestClient

from demo.server import build_demo


def test_the_demo_starts_a_run_from_a_task(tmp_path: Path) -> None:
    with TestClient(build_demo(Path("/usr/bin/git"), tmp_path)) as client:
        created = client.post("/api/runs", json={"task": "Add a note", "tags": ["demo"]})
        assert created.status_code == 201, created.text
        listed = client.get("/api/runs", params={"kind": "workflow"}).json()
    assert [(run["id"], run["tags"]) for run in listed] == [(created.json()["id"], ["demo"])]
