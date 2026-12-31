import itertools
import os
import sqlite3
import subprocess
from contextlib import AbstractContextManager
from datetime import UTC, datetime
from threading import Event

import pytest

from demo.fakes import FakeExecutionNode
from nightdokk.adapters.host import SleepGuard
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.background import KeepAwake
from nightdokk.app.node_watch import NodeWatch
from nightdokk.core.models import PausedLimitInfo, Session
from nightdokk.core.state_machine import SessionState
from support import session_like

WORKS = {SessionState.QUEUED, SessionState.PROVISIONING, SessionState.RUNNING}


@pytest.mark.parametrize("state", list(SessionState))
def test_the_computer_stays_awake_only_for_a_session_that_works(
    stored_session: tuple[Database, Session], state: SessionState
) -> None:
    database, session = stored_session
    sessions = SqliteSessionRepository(database)
    paused = state == SessionState.PAUSED_LIMIT
    limit = PausedLimitInfo(resume_at=datetime(2027, 1, 1, tzinfo=UTC)) if paused else None
    sessions.update_session(session_like(session, state=state, paused_limit=limit))
    held: list[bool] = []
    KeepAwake(sessions, NodeWatch(FakeExecutionNode()), held.append).tick()
    assert held == [state in WORKS]


def test_the_computer_may_sleep_while_podman_does_not_answer(
    stored_session: tuple[Database, Session],
) -> None:
    database, _ = stored_session
    node = NodeWatch(FakeExecutionNode())
    node.down = True
    held: list[bool] = []
    KeepAwake(SqliteSessionRepository(database), node, held.append).tick()
    assert held == [False]


def test_one_snapshot_of_the_database_decides(
    stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    database, _ = stored_session
    opened: list[None] = []
    connect = database.connect

    def counted() -> AbstractContextManager[sqlite3.Connection]:
        opened.append(None)
        return connect()

    monkeypatch.setattr(database, "connect", counted)
    KeepAwake(SqliteSessionRepository(database), NodeWatch(FakeExecutionNode()), _ignore).tick()
    assert len(opened) == 1


class _Stops(Event):
    def __init__(self, ticks: int) -> None:
        super().__init__()
        self._ticks = ticks

    def wait(self, timeout: float | None = None) -> bool:
        assert timeout == 1
        self._ticks -= 1
        return self._ticks < 0


def test_it_looks_every_second_and_lets_go_when_it_stops(
    stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    database, _ = stored_session
    sessions = SqliteSessionRepository(database)
    looks = 0
    held: list[bool] = []

    def fails_once() -> bool:
        nonlocal looks
        looks += 1
        if looks == 1:
            raise sqlite3.OperationalError("database is locked")
        return True

    monkeypatch.setattr(sessions, "has_working_session", fails_once)
    KeepAwake(sessions, NodeWatch(FakeExecutionNode()), held.append).run(_Stops(3))
    assert held == [True, True, False]


def _ignore(awake: bool) -> None:
    pass


class _Process:
    def __init__(self, arguments: tuple[str, ...]) -> None:
        self.arguments = arguments
        self.alive = True
        self.reaped = False

    def poll(self) -> int | None:
        self.reaped = self.reaped or not self.alive
        return None if self.alive else 0

    def kill(self) -> None:
        self.alive = False

    def wait(self) -> int:
        self.reaped = True
        return 0


class _Computer:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.started: list[_Process] = []
        monkeypatch.setattr(subprocess, "Popen", self._start)

    def _start(self, arguments: tuple[str, ...], *, stdin: int) -> _Process:
        assert stdin == subprocess.DEVNULL
        self.started.append(_Process(arguments))
        return self.started[-1]


@pytest.mark.parametrize("steps", list(itertools.product(("work", "idle", "dies"), repeat=4)))
def test_one_caffeinate_runs_exactly_while_it_is_needed(
    monkeypatch: pytest.MonkeyPatch, steps: tuple[str, ...]
) -> None:
    computer = _Computer(monkeypatch)
    guard = SleepGuard("darwin")
    for step in steps:
        if step == "dies":
            for process in computer.started:
                process.alive = False
            continue
        guard.hold(step == "work")
        running = [process for process in computer.started if process.alive]
        assert len(running) == (step == "work")
        assert all(p.reaped for p in computer.started if not p.alive)
    expected = ("/usr/bin/caffeinate", "-i", "-w", str(os.getpid()))
    assert {p.arguments for p in computer.started} <= {expected}


def test_work_that_goes_on_keeps_the_same_caffeinate(monkeypatch: pytest.MonkeyPatch) -> None:
    computer = _Computer(monkeypatch)
    guard = SleepGuard("darwin")
    for _ in range(3):
        guard.hold(True)
    assert len(computer.started) == 1


def test_nothing_runs_on_another_system(monkeypatch: pytest.MonkeyPatch) -> None:
    computer = _Computer(monkeypatch)
    SleepGuard("linux").hold(True)
    assert computer.started == []


def test_a_missing_caffeinate_is_logged_once_and_tried_again(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    tried: list[object] = []

    def missing(arguments: tuple[str, ...], *, stdin: int) -> None:
        tried.append(arguments)
        raise FileNotFoundError(arguments[0])

    monkeypatch.setattr(subprocess, "Popen", missing)
    guard = SleepGuard("darwin")
    for _ in range(3):
        guard.hold(True)
    assert len(tried) == 3
    assert [record.message for record in caplog.records] == [
        "The computer may fall asleep while agents work"
    ]
