import asyncio
import sqlite3
import subprocess
from collections.abc import AsyncGenerator, Iterable, Iterator
from contextlib import asynccontextmanager, closing
from functools import partial
from pathlib import Path
from threading import Event, Semaphore

import pytest
from fastapi import FastAPI
from httpx2 import ASGITransport, AsyncClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite import database
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.ports import ContainerSpec
from nightdokk.features.remote_access import feature as remote_access
from nightdokk.features.remote_access.service import REOPENING
from nightdokk.features.update_try import feature as update_try
from support import GIT

ACCESS = "/api/remote-access"


class WorkingAgent(FakeExecutionNode):
    def __init__(self, launched: Iterable[ContainerSpec] = ()) -> None:
        super().__init__()
        self.launched.extend(launched)
        self.running = True
        self.lines = ["id\n", "progress\n", "progress\n", "done\n"]
        self.followed = Semaphore(0)
        self.finishes = Event()
        self.ended = Event()
        self.ended.set()

    def stream_logs(self, container_id: str) -> Iterator[str]:
        self.ended.clear()
        try:
            yield from self.lines[:2]
            self.followed.release()
            assert self.finishes.wait(60)
            yield from self.lines[2:]
            self.running = False
        finally:
            self.ended.set()


@pytest.fixture
def agents() -> Iterator[list[WorkingAgent]]:
    working: list[WorkingAgent] = []
    yield working
    for agent in working:
        agent.finishes.set()
    for agent in working:
        assert agent.ended.wait(20)


def _version(folder: Path, path: Path, node: FakeExecutionNode) -> FastAPI:
    return build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(path, folder / "backups"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=node,
            providers={"codex": FakeProvider()},
            storage=SessionStorage(folder / "sessions", folder / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )


@asynccontextmanager
async def _running(app: FastAPI) -> AsyncGenerator[AsyncClient]:
    async with app.router.lifespan_context(app):
        transport = ASGITransport(app, client=("127.0.0.1", 50000))
        async with AsyncClient(transport=transport, base_url="http://localhost") as local:
            yield local


async def _follows(node: WorkingAgent) -> bool:
    return await asyncio.to_thread(node.followed.acquire, timeout=20)


async def _access_is_open(local: AsyncClient) -> bool:
    reopening = {task for task in asyncio.all_tasks() if task.get_name() == REOPENING}
    if reopening:
        await asyncio.wait(reopening, timeout=20)
    return (await local.get(ACCESS)).json()["available"]


async def _start_the_agent(local: AsyncClient, project: Path) -> str:
    for args in (["init", "-q", "-b", "main"], ["commit", "-q", "--allow-empty", "-m", "x"]):
        author = ["-c", "user.name=T", "-c", "user.email=t@example.com"]
        subprocess.run([GIT, *author, *args], cwd=project, check=True)
    made = await local.post("/api/projects", json={"name": "demo", "repo_path": str(project)})
    session = {"title": "Work", "provider": "codex", "agent": "coder", "prompt": "Run tests"}
    started = await local.post("/api/sessions", json={**session, "project_id": made.json()["id"]})
    assert (made.status_code, started.status_code) == (201, 201), started.text
    return f"/api/sessions/{started.json()['id']}"


async def _connect(local: AsyncClient) -> tuple[str, dict[str, str]]:
    assert (await local.put(ACCESS, json={"enabled": True})).status_code == 200
    link: str = (await local.post(f"{ACCESS}/links")).json()["url"]
    site = link.split("/connect/", maxsplit=1)[0]
    async with AsyncClient(headers={"Origin": site}) as device:
        assert (await device.post(link)).status_code == 303
        return site, dict(device.cookies)


def _try_on_a_copy(folder: Path, path: Path, node: FakeExecutionNode) -> int:
    copy = folder / "try" / "dock.db"
    copy.parent.mkdir()
    with closing(sqlite3.connect(path)) as real:
        real.execute("VACUUM INTO ?", (str(copy),))

    def migrate() -> None:
        with closing(database.Database(copy)) as opened:
            opened.migrate()

    trial = update_try.Trial(copy, migrate, lambda: _version(copy.parent, copy, node))
    return update_try.run(trial, lambda _: None)


async def test_a_working_agent_and_a_device_are_kept_by_a_version_with_a_new_migration(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, agents: list[WorkingAgent]
) -> None:
    def build_pages(folder: Path, _: object) -> None:
        (folder / "index.html").write_text("the product", encoding="utf-8")

    monkeypatch.setattr("nightdokk.bootstrap.home_address", lambda: "127.0.0.1")
    monkeypatch.setattr("nightdokk.bootstrap.build_pages", build_pages)
    any_port = partial(remote_access.RemoteAccessWiring, port=0)
    monkeypatch.setattr(remote_access, "RemoteAccessWiring", any_port)
    project, path, before = tmp_path / "project", tmp_path / "dock.db", WorkingAgent()
    project.mkdir()
    agents.append(before)
    async with _running(_version(tmp_path, path, before)) as local:
        session = await _start_the_agent(local, project)
        assert await _follows(before)
        site, cookies = await _connect(local)

        known = database.migration_directories()
        newer = tmp_path / "newer"
        newer.mkdir()
        (newer / "299901010000_newer.sql").write_text(
            "CREATE INDEX newer_sessions ON sessions (title); "
            "ALTER TABLE connected_devices ADD COLUMN newer TEXT;"
        )
        monkeypatch.setattr(database, "migration_directories", lambda: (*known, newer))
        assert await asyncio.to_thread(_try_on_a_copy, tmp_path, path, before) == 0
    node = WorkingAgent(before.launched)
    agents.append(node)

    async with _running(_version(tmp_path, path, node)) as local:
        assert await _access_is_open(local)
        async with AsyncClient(base_url=site, cookies=cookies) as device:
            assert (await device.get("/")).text == "the product"
            assert await _follows(node)
            assert (len(node.launched), node.stopped) == (1, [])
            node.finishes.set()
            events = (await device.get(f"{session}/events/stream", timeout=20)).text
            finished = (await device.get(session)).json()

    assert (finished["state"], finished["stream_line_offset"]) == ("completed", 4)
    assert events.count("tool_call") == 2
    assert (len(node.launched), before.stopped) == (1, [])
    with closing(sqlite3.connect(path)) as conn:
        assert conn.execute("SELECT newer FROM connected_devices").fetchall() == [(None,)]
