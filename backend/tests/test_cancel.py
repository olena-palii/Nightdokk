import sqlite3
from collections.abc import Callable
from contextlib import closing, suppress
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from threading import Event, Thread, current_thread
from uuid import UUID

import pytest

from nightdokk.app.containers import NetworkReleases
from nightdokk.app.endings import End, Endings, Reason
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.stops import can_cancel
from nightdokk.core.models import BlockedHost, NetworkBlockedPayload, Session, StopKind
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    NodeTimeoutError,
    NodeUnavailableError,
)
from nightdokk.core.state_machine import InvalidTransitionError, SessionState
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

    refused = BlockedHost(host="example.com", count=1)
    execution.blocked = NetworkBlockedPayload(hosts=(refused,), more_hosts=0)

    assert launch(lifecycle).state is SessionState.CANCELLED

    assert service.get_session(session.id).state is SessionState.CANCELLED
    launched = str(len(execution.launched))
    assert execution.stopped[-1] == launched
    assert execution.released[-1] == launched
    assert "network_blocked" in [event.kind for event in service.events_after(session.id, 0)]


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

    ended = service.get_session(session.id)
    assert (ended.state, ended.container_id) == (SessionState.CANCELLED, "2")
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


def _is_locked(folder: Path) -> bool:
    with closing(sqlite3.connect(folder / "test.db", timeout=0)) as other:
        try:
            other.execute("BEGIN IMMEDIATE")
        except sqlite3.OperationalError:
            return True
    return False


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
        locked.append(_is_locked(tmp_path))

    def exited(container_id: str) -> ContainerInfo:
        return replace(inspect(container_id), exit_code=code)

    monkeypatch.setattr(execution, "release_network", release)
    monkeypatch.setattr(execution, "inspect_container", exited)

    service.consume_logs(session.id)

    assert locked == [False]


def test_an_early_network_result_waits_for_a_cancel_under_way_and_is_dropped_after_it(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    running = service.start(session, "hello")
    networks = NetworkReleases(execution)
    refused = BlockedHost(host="example.com", count=1)
    execution.blocked = NetworkBlockedPayload(hosts=(refused,), more_hosts=0)

    with networks.released(running):
        networks.forget(running)
    assert networks.release(running) == execution.blocked
    assert execution.released == ["1"]

    with networks.released(running):
        networks.forget(service.cancel(session.id))
    execution.released.clear()
    networks.release(running)
    assert execution.released == ["1"]


def test_a_repeated_cancel_releases_the_network_that_could_not_be_released_before(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n"]
    stopping, read = Event(), Event()
    inspect = execution.inspect_container

    def refuse_cancel() -> None:
        with pytest.raises(RuntimeError, match="Cannot connect"):
            service.cancel(session.id)

    cancel = Thread(target=refuse_cancel)

    def fail_stop(_: str) -> None:
        stopping.set()
        assert read.wait(5)
        raise RuntimeError("Cannot connect to Podman")

    def fail_release(_: str) -> None:
        raise RuntimeError("Cannot connect to Podman")

    def cancel_meanwhile(container_id: str) -> ContainerInfo:
        cancel.start()
        assert stopping.wait(5)
        return inspect(container_id)

    with monkeypatch.context() as patch:
        patch.setattr(execution, "inspect_container", cancel_meanwhile)
        patch.setattr(execution, "stop_container", fail_stop)
        patch.setattr(execution, "release_network", fail_release)
        service.consume_logs(session.id)
        read.set()
        cancel.join(5)
    assert service.get_session(session.id).state is SessionState.RUNNING

    refused = BlockedHost(host="example.com", count=1)
    execution.blocked = NetworkBlockedPayload(hosts=(refused,), more_hosts=0)
    assert service.cancel(session.id).state is SessionState.CANCELLED

    kinds = [event.kind for event in service.events_after(session.id, 0)]
    assert "network_blocked" in kinds


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_a_container_left_by_a_cancel_that_failed_is_stopped_before_the_next_resume(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    stopping, resumed = Event(), Event()

    def refuse_cancel() -> None:
        with pytest.raises(RuntimeError, match="podman stop failed"):
            service.cancel(session.id)

    cancel = Thread(target=refuse_cancel)
    stop = execution.stop_container

    def fail_during_cancel(container_id: str) -> None:
        if not cancel.is_alive():
            return stop(container_id)
        if container_id == "1":
            stopping.set()
            assert resumed.wait(5)
        raise RuntimeError("podman stop failed")

    def cancel_meanwhile() -> None:
        if len(execution.launched) == 2:
            cancel.start()
            assert stopping.wait(5)

    monkeypatch.setattr(execution, "stop_container", fail_during_cancel)
    _during_launch(lifecycle, monkeypatch, cancel_meanwhile)
    launch(lifecycle)
    resumed.set()
    cancel.join(5)
    waiting = service.get_session(session.id)
    assert waiting.state in (SessionState.PAUSED_LIMIT, SessionState.WAITING_INPUT)
    execution.stopped.clear()

    launch(lifecycle)

    assert service.get_session(session.id).container_id == "3"
    assert execution.stopped == ["2"]


def test_a_network_release_that_failed_is_tried_again_and_never_replaces_a_result(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    running = service.start(session, "hello")
    refused = BlockedHost(host="example.com", count=1)
    blocked = NetworkBlockedPayload(hosts=(refused,), more_hosts=0)
    networks = NetworkReleases(execution)

    def fail(_: str) -> None:
        raise RuntimeError("Cannot connect to Podman")

    with monkeypatch.context() as patch:
        patch.setattr(execution, "release_network", fail)
        with networks.released(running):
            networks.forget(running)
    execution.blocked = blocked
    assert networks.release(running) == blocked

    with networks.released(running):
        networks.forget(running)
    monkeypatch.setattr(execution, "release_network", fail)
    with networks.released(running):
        assert networks.release(running) == blocked


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_no_container_starts_once_a_cancel_has_finished(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    stop = execution.stop_container

    def cancel_first(container_id: str) -> None:
        monkeypatch.setattr(execution, "stop_container", stop)
        service.cancel(session.id)
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", cancel_first)

    assert launch(lifecycle).state is SessionState.CANCELLED
    assert len(execution.launched) == 1


@pytest.mark.parametrize("fails", [False, True])
def test_a_cancel_asks_for_the_network_once_while_the_log_reader_finishes(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, *, fails: bool
) -> None:
    service, session, execution, _, _ = lifecycle
    running = service.start(session, "hello")
    networks = NetworkReleases(execution)
    asked: list[str] = []

    def release(container_id: str) -> None:
        asked.append(container_id)
        if fails:
            raise RuntimeError("Cannot connect to Podman")

    def finish_reading() -> None:
        with networks.released(running):
            networks.forget(running)

    monkeypatch.setattr(execution, "release_network", release)
    reader = Thread(target=finish_reading)

    with networks.released(running):
        reader.start()
        reader.join(5)
        assert networks.release(running) is None

    assert asked == ["1", "1"]


def test_a_cancel_whose_stops_time_out_can_be_sent_again(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")

    def hang(_: str) -> None:
        raise NodeTimeoutError

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", hang)
        with pytest.raises(NodeUnavailableError):
            service.cancel(session.id)

    assert service.cancel(session.id).state is SessionState.CANCELLED


@pytest.mark.parametrize("stop_fails", [False, True])
def test_a_cancel_sent_while_the_session_is_being_stopped_still_wins(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, *, stop_fails: bool
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    stopping, release = Event(), Event()
    stop = execution.stop_container
    wait = Endings.wait
    ended: list[Session] = []

    def slow_stop(container_id: str) -> None:
        stopping.set()
        assert release.wait(5)
        if stop_fails and current_thread() is stalled:
            raise RuntimeError("podman stop failed")
        stop(container_id)

    def stop_stalled() -> None:
        with suppress(RuntimeError):
            service.stop(session.id, StopKind.STALLED)

    def wait_for_the_other_stop(endings: Endings, session_id: UUID) -> None:
        release.set()
        wait(endings, session_id)

    stalled = Thread(target=stop_stalled)
    cancel = Thread(target=lambda: ended.append(service.cancel(session.id)))
    monkeypatch.setattr(execution, "stop_container", slow_stop)
    monkeypatch.setattr(Endings, "wait", wait_for_the_other_stop)
    stalled.start()
    assert stopping.wait(5)
    cancel.start()
    stalled.join(5)
    cancel.join(5)

    assert [result.state for result in ended] == [SessionState.CANCELLED]
    stored = service.get_session(session.id)
    assert (stored.state, stored.stop) == (SessionState.CANCELLED, None)


def test_the_database_is_free_while_an_outage_is_recorded(
    lifecycle: Lifecycle, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    locked: list[bool] = []

    def release(_: str) -> None:
        locked.append(_is_locked(tmp_path))

    monkeypatch.setattr(execution, "release_network", release)

    service.hold_for_problem(session.id, SessionState.RUNNING, NodeUnavailableError())

    assert locked == [False]
    assert service.get_session(session.id).state is not SessionState.RUNNING


def test_a_cancel_whose_work_another_stop_has_just_done_succeeds(lifecycle: Lifecycle) -> None:
    service, session, _, _, _ = lifecycle
    service.start(session, "hello")

    def end_after_another_stop(session_id: UUID, *_: object) -> Session:
        service.cancel(session_id)
        current = service.get_session(session_id)
        assert can_cancel(current)
        return current

    ended = Endings().cancel(session.id, end_after_another_stop, service.get_session)

    assert ended.state is SessionState.CANCELLED
    with pytest.raises(InvalidTransitionError):
        service.cancel(session.id)


@pytest.mark.parametrize(
    ("lines", "ended"),
    [
        (["id\n"], SessionState.PAUSED_LIMIT),
        ([], SessionState.RUNNING),
        ([], SessionState.CANCELLED),
    ],
)
def test_a_cancel_waits_until_an_outage_is_recorded(
    lifecycle: Lifecycle,
    monkeypatch: pytest.MonkeyPatch,
    lines: list[str],
    ended: SessionState,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = lines
    execution.interrupt = True
    with suppress(OSError, RuntimeError):
        service.consume_logs(session.id)
    stops = ended is SessionState.CANCELLED
    settled = Event()
    wait = Endings.wait

    def refuse(_: str) -> None:
        raise RuntimeError("podman stop failed")

    def cancel() -> None:
        with suppress(RuntimeError):
            service.cancel(session.id)
        settled.set()

    def wait_for_the_outage(endings: Endings, session_id: UUID) -> None:
        settled.set()
        wait(endings, session_id)

    canceller = Thread(target=cancel)

    def cancel_meanwhile(_: str) -> None:
        canceller.start()
        assert settled.wait(5)

    monkeypatch.setattr(Endings, "wait", wait_for_the_outage)
    if not stops:
        monkeypatch.setattr(execution, "stop_container", refuse)
    monkeypatch.setattr(execution, "release_network", cancel_meanwhile)

    service.hold_for_problem(session.id, SessionState.RUNNING, NodeUnavailableError())
    canceller.join(5)

    assert service.get_session(session.id).state is ended
    assert execution.stopped == (["1"] if stops else [])


def test_a_cancel_is_refused_while_a_container_that_started_meanwhile_does_not_stop(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, _reply)
    stopping, launched = Event(), Event()
    refused: list[NodeUnavailableError] = []
    stop = execution.stop_container

    def cancel() -> None:
        try:
            service.cancel(session.id)
        except NodeUnavailableError as exc:
            refused.append(exc)

    canceller = Thread(target=cancel)

    def stop_only_the_first(container_id: str) -> None:
        if container_id == "2":
            raise NodeTimeoutError
        if current_thread() is canceller:
            stopping.set()
            assert launched.wait(5)
        stop(container_id)

    def cancel_meanwhile() -> None:
        canceller.start()
        assert stopping.wait(5)

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", stop_only_the_first)
        _during_launch(lifecycle, patch, cancel_meanwhile)
        _reply(lifecycle)
        launched.set()
        canceller.join(5)

    waiting = service.get_session(session.id)
    assert (waiting.state, waiting.container_id) == (SessionState.WAITING_INPUT, "2")
    assert len(refused) == 1
    assert service.cancel(session.id).state is SessionState.CANCELLED
    assert execution.stopped[-1] == "2"


def test_a_cancel_already_sent_wins_over_a_clean_exit(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "done\n"]
    cancel = Endings.cancel

    def exit_before_the_stop(
        endings: Endings, session_id: UUID, end: End, read: Callable[[UUID], Session]
    ) -> Session:
        def exit_first(
            ended: UUID, state: SessionState, error: Reason, still: Callable[[Session], bool]
        ) -> Session:
            service.consume_logs(ended)
            return end(ended, state, error, still)

        return cancel(endings, session_id, exit_first, read)

    monkeypatch.setattr(Endings, "cancel", exit_before_the_stop)

    assert service.cancel(session.id).state is SessionState.CANCELLED
    assert execution.stopped == ["1"]
