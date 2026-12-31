import asyncio
import sqlite3
import subprocess
from collections.abc import AsyncIterator, Iterator
from datetime import timedelta
from pathlib import Path
from threading import Event
from time import monotonic
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx2 import ASGITransport, AsyncClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.app.session_host import SessionStorage
from nightdokk.app.stopping import StartGate, StoppingError
from nightdokk.app.stream_files import ReplyFile
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.ports import ContainerSpec
from nightdokk.core.state_machine import SessionState
from support import GIT, Lifecycle, open_question
from test_orchestrator_runner import PIPELINE

_SAFETY = 10


class PreparingNode(FakeExecutionNode):
    def __init__(self) -> None:
        super().__init__()
        self.running = True
        self.preparing = Event()
        self.release = Event()
        self.finished = Event()

    def start_container(self, spec: ContainerSpec) -> str:
        if not self.launched:
            self.preparing.set()
            assert self.release.wait(_SAFETY)
        return super().start_container(spec)

    def stream_logs(self, container_id: str) -> Iterator[str]:
        assert self.finished.wait(_SAFETY)
        yield from ()


@pytest.fixture
def node() -> Iterator[PreparingNode]:
    node = PreparingNode()
    yield node
    node.release.set()
    node.finished.set()


@pytest.fixture
def app(tmp_path: Path, node: PreparingNode) -> FastAPI:
    repo = tmp_path / "repo"
    subprocess.run([GIT, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run(
        [
            GIT,
            "-c",
            "user.name=T",
            "-c",
            "user.email=t@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "x",
        ],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    return build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(tmp_path / "dock.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=node,
            providers={"codex": FakeProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app), base_url="http://dock") as client:
        yield client


async def _create(client: AsyncClient, project_id: str) -> tuple[int, dict[str, object]]:
    response = await client.post(
        "/api/sessions",
        json={
            "project_id": project_id,
            "title": "Session",
            "provider": "codex",
            "agent": "coder",
            "prompt": "Run tests",
        },
    )
    return response.status_code, response.json()


async def test_restart_waits_for_a_session_being_prepared(
    app: FastAPI, client: AsyncClient, node: PreparingNode, tmp_path: Path
) -> None:
    lifespan = app.router.lifespan_context(app)
    await lifespan.__aenter__()
    project = await client.post(
        "/api/projects", json={"name": "Test", "repo_path": str(tmp_path / "repo")}
    )
    project_id = project.json()["id"]
    creating = asyncio.create_task(_create(client, project_id))
    assert await asyncio.to_thread(node.preparing.wait, _SAFETY)

    stopping = asyncio.create_task(lifespan.__aexit__(None, None, None))
    await asyncio.sleep(0)
    refused_status, refused = await _create(client, project_id)
    assert refused_status == 503
    assert refused == {"detail": "Nightdokk is stopping, so no session can start"}
    assert not stopping.done()

    node.release.set()
    created_status, created = await creating
    await stopping
    assert created_status == 201
    assert created["state"] == SessionState.RUNNING
    sessions = (await client.get("/api/sessions")).json()
    assert [(session["id"], session["state"]) for session in sessions] == [
        (created["id"], SessionState.RUNNING)
    ]
    assert len(node.launched) == 1


async def test_orchestrators_and_replies_are_refused_after_the_stop(
    app: FastAPI, client: AsyncClient, node: PreparingNode, tmp_path: Path
) -> None:
    node.release.set()
    async with app.router.lifespan_context(app):
        project = await client.post(
            "/api/projects", json={"name": "Test", "repo_path": str(tmp_path / "repo")}
        )
        _, session = await _create(client, project.json()["id"])
    project_id = project.json()["id"]
    created = await client.post(
        "/api/orchestrators", json={"project_id": project_id, "yaml": PIPELINE}
    )
    approved = await client.post(
        f"/api/orchestrators/{uuid4()}/approve", json={"session_id": str(uuid4())}
    )
    replied = await client.post(
        f"/api/sessions/{session['id']}/reply",
        data={"question": 1, "text": "Use this"},
        files={"files": ("input.txt", b"yes", "text/plain")},
    )
    assert [created.status_code, approved.status_code, replied.status_code] == [503, 503, 503]
    assert (await client.get(f"/api/sessions/{session['id']}/artifacts")).json() == []
    with sqlite3.connect(tmp_path / "dock.db") as conn:
        assert conn.execute("SELECT count(*) FROM orchestrator_runs").fetchone() == (0,)


def test_a_reply_after_the_stop_stores_no_attachment(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    service.consume_logs(session.id)
    service.starts.stop(60)
    with pytest.raises(StoppingError):
        service.reply(
            session.id,
            open_question(service, session.id),
            "Use this",
            (ReplyFile("input.txt", "text/plain", b"yes"),),
        )
    assert service.list_artifacts(session.id) == []
    assert not any(service.artifact_directory(session.id).glob("*input.txt"))
    assert service.get_session(session.id).state is SessionState.WAITING_INPUT


def test_a_paused_session_does_not_resume_after_the_stop(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "quota\n"]
    service.consume_logs(session.id)
    clock.offset = timedelta(minutes=6)
    service.starts.stop(60)
    with pytest.raises(StoppingError):
        service.resume_limit(session.id)
    assert service.get_session(session.id).state is SessionState.PAUSED_LIMIT
    assert len(execution.launched) == 1


def test_the_wait_ends_at_the_deadline_of_the_first_stop_request() -> None:
    gate = StartGate()
    with gate.starting():
        gate.stop(0)
        gate.stop(60)
        asked = monotonic()
        assert gate.wait() is False
        assert monotonic() - asked < 30
    assert gate.wait() is True


def test_a_start_already_inside_the_gate_may_finish_its_session() -> None:
    gate = StartGate()
    with gate.starting():
        gate.stop(60)
        with gate.starting():
            pass
    with pytest.raises(StoppingError), gate.starting():
        pass
