import asyncio
import json
import os
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from threading import Event

import httpx2 as httpx
import pytest
from fastapi import FastAPI

from demo.fakes import FakeClock, FakeConnection, FakeProvider
from nightdokk import bootstrap
from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.background import BackgroundLoop, Beside
from nightdokk.app.log_readers import LogReaders
from nightdokk.app.session_host import SessionStorage
from nightdokk.app.sessions import SessionService
from nightdokk.core.flags import FeatureFlags
from story_answers import Json, events_of
from story_github import StoryGitHub
from story_podman import StoryGit, StoryPodman
from story_requests import StoryRequests
from story_turns import StoryLock, StoryTurns, spawned_by
from support import GIT
from turns import TurnCondition

LOCKS = (
    "nightdokk.app.orchestrator_runner.RLock",
    "nightdokk.app.branches.RLock",
    "nightdokk.app.run_starts.Lock",
    "nightdokk.app.sessions.Lock",
)


@dataclass(frozen=True)
class Answer:
    status: int
    body: Json


@dataclass(frozen=True)
class Asked:
    method: str
    path: str
    body: Json
    form: dict[str, str] | None
    files: list[tuple[str, tuple[str, bytes, str]]] | None


def _body_of(response: httpx.Response) -> Json:
    kind = response.headers.get("content-type", "").split(";")[0]
    if kind == "text/event-stream":
        return events_of(response.text)
    return json.loads(response.text) if kind == "application/json" else response.text


class _OneRound(Event):
    def __init__(self) -> None:
        super().__init__()
        self._rounds = 1

    def wait(self, timeout: float | None = None) -> bool:
        self._rounds -= 1
        return self._rounds < 0


@dataclass(frozen=True)
class _Server:
    app: FastAPI
    database: Database
    service: SessionService
    jobs: BackgroundLoop
    beside: tuple[Beside, ...]


class StoryWorld:
    def __init__(self, folder: Path, patch: pytest.MonkeyPatch) -> None:
        self._folder = folder
        self._patch = patch
        self.home = folder / "home"
        self._keep_this_computer_out()
        self._create_home()
        self.clock = FakeClock()
        self.turns = StoryTurns(self.clock)
        self.requests = StoryRequests(self.turns)
        self.podman = StoryPodman(self.requests)
        self.github = StoryGitHub(folder, self.home.resolve(), self.requests, self.clock.now)
        self._server = self._start()

    def _keep_this_computer_out(self) -> None:
        for name in [name for name in os.environ if name.startswith(("NIGHTDOKK_", "GIT_"))]:
            self._patch.delenv(name)
        self._patch.setenv("HOME", str(self._folder))
        self._patch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
        self._patch.setenv("GIT_CONFIG_NOSYSTEM", "1")

    def _create_home(self) -> None:
        identity = ("-c", "user.name=Owner", "-c", "user.email=owner@example.com")
        for command in (
            (GIT, "init", "-b", "main", str(self.home)),
            (GIT, "-C", str(self.home), *identity, "commit", "--allow-empty", "-m", "Begin"),
        ):
            subprocess.run(command, check=True, capture_output=True)

    def _start(self) -> _Server:
        turns = self.turns
        built: list[tuple[Database, SessionService, BackgroundLoop, tuple[Beside, ...]]] = []

        def lifespan_of(
            database: Database,
            service: SessionService,
            jobs: BackgroundLoop,
            beside: tuple[Beside, ...],
        ) -> None:
            built.append((database, service, jobs, beside))

        async def at_once[Result](
            work: Callable[..., Result], *args: object, **options: object
        ) -> Result:
            return work(*args, **options)

        spawn = spawned_by(turns)
        story_git = partial(StoryGit, podman=self.podman, home=self.home)
        self._patch.setattr("fastapi.routing.run_in_threadpool", at_once)
        self._patch.setattr(bootstrap, "lifespan_of", lifespan_of)
        self._patch.setattr(bootstrap, "in_thread", spawn)
        self._patch.setattr(bootstrap, "GitVcsAdapter", story_git)
        self._patch.setattr("nightdokk.app.session_turns.Condition", lambda: TurnCondition(turns))
        for name in LOCKS:
            self._patch.setattr(name, lambda: StoryLock(turns))
        app = bootstrap.build_app(
            flags=FeatureFlags(),
            database=bootstrap.DatabaseFiles(self._folder / "story.db"),
            git_binary=Path(GIT),
            runtime=bootstrap.SessionRuntime(
                execution=self.podman,
                providers={"claude": FakeProvider(), "codex": FakeProvider()},
                connection=FakeConnection(),
                storage=SessionStorage(
                    self._folder / "sessions", self._folder / "artifacts", 1000, 1024 * 1024
                ),
                image="story-image",
                clock=self.clock,
                home=self.home,
                remotes=self.github.remotes(),
            ),
        )
        ((database, service, jobs, beside),) = built
        service.readers = LogReaders(service, spawn, turns.sleep)
        stopped = Event()
        stopped.set()
        turns.add("background", partial(jobs.run, stopped, Event()))
        turns.settle()
        return _Server(app, database, service, jobs, beside)

    def restart(self) -> None:
        self.close()
        self.turns = StoryTurns(self.clock)
        self.requests.turns = self.turns
        self._server = self._start()

    def close(self) -> None:
        self.turns.end()
        self._server.database.close()

    def call(self, asked: Asked, answered: Callable[[Answer], None]) -> None:
        async def ask() -> httpx.Response:
            transport = httpx.ASGITransport(app=self._server.app, raise_app_exceptions=False)
            async with httpx.AsyncClient(transport=transport, base_url="http://story") as client:
                return await client.request(
                    asked.method, asked.path, json=asked.body, data=asked.form, files=asked.files
                )

        def work() -> None:
            response = asyncio.run(ask())
            answered(Answer(response.status_code, _body_of(response)))

        self.turns.add(f"{asked.method} {asked.path}", work)

    def work_in_background(self) -> None:
        self._once("background", self._server.jobs.run_due)
        for number, loop in enumerate(self._server.beside):
            self._once(f"beside {number}", partial(loop.run, _OneRound()))
        self.turns.settle()

    def _once(self, name: str, work: Callable[[], None]) -> None:
        if not self.turns.is_busy(name):
            self.turns.add(name, work)
