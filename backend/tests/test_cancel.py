import sqlite3
from collections.abc import Callable
from contextlib import closing
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from threading import Event, Thread

import pytest

from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import Session
from nightdokk.core.ports import ContainerInfo, ContainerSpec, NodeUnavailableError
from nightdokk.core.state_machine import SessionState
from support import Lifecycle

type Launch = Callable[[Lifecycle], Session]


def _first_start(lifecycle: Lifecycle) -> Session:
    service, session, *_ = lifecycle
    return service.start(session, "hello")


def _reply(lifecycle: Lifecycle) -> Session:
    service, session, *_ = lifecycle
    question = service.get_session(session.id).question_id
    assert question is not None
    return service.reply(session.id, question, "this file")


def _limit_resume(lifecycle: Lifecycle) -> Session:
    service, session, _, clock, _ = lifecycle
    clock.offset = timedelta(minutes=6)
    LimitScheduler(service, clock, lambda _: None).tick()
    return service.get_session(session.id)


def _stop_at(lifecycle: Lifecycle, line: str) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", f"{line}\n"]
    service.consume_logs(session.id)


def _prepare(lifecycle: Lifecycle, launch: Launch) -> None:
    if launch is not _first_start:
        _stop_at(lifecycle, "wait" if launch is _reply else "quota")


def _during_launch(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, action: Callable[[], object]
) -> None:
    execution = lifecycle[2]
    start = execution.start_container

    def launch(spec: ContainerSpec) -> str:
        container = start(spec)
        action()
        return container

    monkeypatch.setattr(execution, "start_container", launch)


@pytest.mark.parametrize("launch", [_first_start, _reply, _limit_resume])
def test_a_cancel_while_a_container_starts_stops_it_and_stays(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    _during_launch(lifecycle, monkeypatch, lambda: service.cancel(session.id))

    assert launch(lifecycle).state is SessionState.CANCELLED

    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert execution.stopped[-1] == str(len(execution.launched))


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_a_container_that_started_while_a_cancel_was_under_way_is_stopped(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    stopping, launched = Event(), Event()
    stop = execution.stop_container
    cancel = Thread(target=service.cancel, args=(session.id,))

    def slow_stop(container_id: str) -> None:
        if container_id == "1" and cancel.is_alive() and not stopping.is_set():
            stopping.set()
            assert launched.wait(5)
        stop(container_id)

    def cancel_meanwhile() -> None:
        cancel.start()
        assert stopping.wait(5)

    monkeypatch.setattr(execution, "stop_container", slow_stop)
    _during_launch(lifecycle, monkeypatch, cancel_meanwhile)

    launch(lifecycle)
    launched.set()
    cancel.join(5)

    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert set(execution.stopped) == {"1", "2"}


def test_a_failed_start_does_not_replace_a_cancel(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle

    def fail(spec: ContainerSpec) -> str:
        service.cancel(spec.session_id)
        raise RuntimeError("no such image")

    monkeypatch.setattr(execution, "start_container", fail)

    assert service.start(session, "hello").state is SessionState.CANCELLED
    assert service.get_session(session.id).state is SessionState.CANCELLED


@pytest.mark.parametrize("code", [0, 1, 137])
def test_a_cancel_during_the_final_container_check_stays(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, code: int
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n"]
    inspect = execution.inspect_container

    def cancel(container_id: str) -> ContainerInfo:
        service.cancel(session.id)
        return replace(inspect(container_id), exit_code=code)

    monkeypatch.setattr(execution, "inspect_container", cancel)

    assert service.consume_logs(session.id).state is SessionState.CANCELLED
    assert service.get_session(session.id).state is SessionState.CANCELLED


@pytest.mark.parametrize(("failures", "state"), [(1, "cancelled"), (2, "running")])
def test_a_cancel_tries_once_more_to_stop_the_container(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, failures: int, state: str
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    stop = execution.stop_container
    refused: list[str] = []

    def refuse(container_id: str) -> None:
        if len(refused) < failures:
            refused.append(container_id)
            raise RuntimeError("podman stop failed")
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", refuse)

    if state == "running":
        with pytest.raises(RuntimeError, match="podman stop failed"):
            service.cancel(session.id)
    else:
        service.cancel(session.id)

    assert service.get_session(session.id).state == state


def test_a_cancel_says_so_when_podman_does_not_answer(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.available = False

    with pytest.raises(NodeUnavailableError):
        service.cancel(session.id)

    execution.available = True
    assert service.cancel(session.id).state is SessionState.CANCELLED


def test_a_container_that_survives_a_cancelled_launch_is_kept_for_the_next_stop(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    service, session, execution, _, _ = lifecycle
    _during_launch(lifecycle, monkeypatch, lambda: service.cancel(session.id))

    def refuse(_: str) -> None:
        raise RuntimeError("podman stop failed")

    monkeypatch.setattr(execution, "stop_container", refuse)

    assert service.start(session, "hello").state is SessionState.CANCELLED

    stored = service.get_session(session.id)
    assert (stored.state, stored.container_id) == (SessionState.CANCELLED, "1")
    assert "Container 1 is still running" in caplog.text


@pytest.mark.parametrize("code", [0, 1, 137])
def test_the_database_is_free_while_the_network_of_an_ended_container_is_released(
    lifecycle: Lifecycle,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    code: int,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n"]
    inspect = execution.inspect_container
    locked: list[bool] = []

    def release(_: str) -> None:
        with closing(sqlite3.connect(tmp_path / "test.db", timeout=0)) as other:
            try:
                other.execute("BEGIN IMMEDIATE")
            except sqlite3.OperationalError:
                locked.append(True)
            else:
                locked.append(False)

    def exited(container_id: str) -> ContainerInfo:
        return replace(inspect(container_id), exit_code=code)

    monkeypatch.setattr(execution, "release_network", release)
    monkeypatch.setattr(execution, "inspect_container", exited)

    service.consume_logs(session.id)

    assert locked == [False]
