from datetime import timedelta
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import FakeClock
from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.inbox import feature as inbox


def _client(path: Path) -> tuple[TestClient, FakeClock]:
    database = Database(path)
    database.migrate()
    clock = FakeClock()
    app = FastAPI()
    inbox.install(app, database, clock)
    return TestClient(app), clock


def _texts(client: TestClient) -> list[str]:
    return [item["text"] for item in client.get("/api/inbox").json()]


def test_a_captured_thought_is_listed_newest_first_and_survives_a_restart(tmp_path: Path) -> None:
    client, clock = _client(tmp_path / "dock.db")
    first = client.post("/api/inbox", json={"text": "  Try a cheaper reviewer \n"})
    clock.offset = timedelta(minutes=1)
    client.post("/api/inbox", json={"text": "Rename the night queue"})

    assert first.status_code == 201
    assert first.json()["text"] == "Try a cheaper reviewer"
    restarted, _ = _client(tmp_path / "dock.db")
    assert _texts(restarted) == ["Rename the night queue", "Try a cheaper reviewer"]


def test_a_dismissed_thought_leaves_the_list_and_the_others_stay(tmp_path: Path) -> None:
    client, _ = _client(tmp_path / "dock.db")
    old = client.post("/api/inbox", json={"text": "old"}).json()
    client.post("/api/inbox", json={"text": "keep"})

    assert client.delete(f"/api/inbox/{old['id']}").status_code == 200
    assert client.delete(f"/api/inbox/{old['id']}").status_code == 200
    assert _texts(client) == ["keep"]
    assert client.delete(f"/api/inbox/{uuid4()}").status_code == 404


def test_an_empty_or_too_long_thought_is_refused(tmp_path: Path) -> None:
    client, _ = _client(tmp_path / "dock.db")

    assert client.post("/api/inbox", json={"text": " \n "}).status_code == 422
    assert client.post("/api/inbox", json={"text": "x" * 10_001}).status_code == 422
    assert client.post("/api/inbox", json={"text": "x" * 10_000}).status_code == 201
    assert _texts(client) == ["x" * 10_000]
