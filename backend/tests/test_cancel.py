import sqlite3
from collections.abc import Callable, Generator
from contextlib import closing, contextmanager, suppress
from dataclasses import replace
from datetime import timedelta
from itertools import product
from pathlib import Path
from threading import Event, Thread, current_thread
from uuid import UUID

import pytest

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.session_turns import SessionTurns
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import (
    BlockedHost,
    NetworkBlockedPayload,
    Session,
    StopKind,
)
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    NodeTimeoutError,
    NodeUnavailableError,
)
from nightdokk.core.state_machine import InvalidTransitionError, SessionState
from support import (
    BLOCKED,
    CancelDuringLaunch,
    Lifecycle,
    after_a_restart,
    after_the_last_look,
    before_waiting,
    cancel_now,
    log_readers,
    run_jobs,
)

type Launch = Callable[[Lifecycle], Session]
type Close = Callable[[SessionService, UUID], Session]
type ClosesAt = Callable[[Lifecycle, pytest.MonkeyPatch, Close], None]

CLOSING: tuple[Close, ...] = (SessionService.cancel, SessionService.archive)
CLOSES = pytest.mark.parametrize("close", CLOSING, ids=["cancel", "archive"])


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
    clock.offset += timedelta(minutes=6)
    LimitScheduler(service, clock).tick()
    return service.get_session(session.id)


def _stop_at(lifecycle: Lifecycle, line: str) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", f"{line}\n"]
    service.consume_logs(session.id)


def _prepare(lifecycle: Lifecycle, launch: Launch) -> None:
    if launch is not _first_start:
        _stop_at(lifecycle, "wait" if launch is _reply else "quota")


@pytest.mark.parametrize("launch", [_first_start, _reply, _limit_resume])
def test_a_cancel_while_a_container_starts_waits_for_it_and_stops_it(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    cancel = CancelDuringLaunch(service, execution, monkeypatch)
    refused = BlockedHost(host="example.com", count=1)
    execution.blocked = NetworkBlockedPayload(hosts=(refused,), more_hosts=0)

    launch(lifecycle)
    cancel.thread.join(5)

    launched = str(len(execution.launched))
    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert execution.stopped[-1] == launched
    assert execution.released[-1] == launched
    assert "network_blocked" in [event.kind for event in service.events_after(session.id, 0)]


@pytest.mark.parametrize("launch", [_first_start, _reply, _limit_resume])
def test_a_launch_keeps_the_state_of_a_session_whose_cancel_cannot_stop_it(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    stop = execution.stop_container

    def stop_only_from_the_launch(container_id: str) -> None:
        if current_thread() is cancel.thread:
            raise NodeTimeoutError
        stop(container_id)

    state = SessionState.PROVISIONING
    if launch is not _first_start:
        state = service.get_session(session.id).state
    with monkeypatch.context() as patch:
        cancel = CancelDuringLaunch(service, execution, patch)
        patch.setattr(execution, "stop_container", stop_only_from_the_launch)
        launch(lifecycle)
        cancel.thread.join(5)

    launched = str(len(execution.launched))
    waiting = service.get_session(session.id)
    assert [type(error) for error in cancel.refused] == [NodeUnavailableError]
    assert (waiting.state, waiting.cancelling) == (state, True)
    assert execution.launched[-1].session_id == session.id
    assert cancel_now(service, session.id).state is SessionState.CANCELLED
    assert execution.stopped[-1] == launched


CHANGES_CONTAINERS = (
    "start_container",
    "stop_container",
    "discard_container",
    "remove_container",
    "release_network",
)


def _close_while_it_starts(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, close: Close
) -> None:
    service, session, execution, _, _ = lifecycle
    start = execution.start_container

    def start_and_close(spec: ContainerSpec) -> str:
        started = start(spec)
        close(service, session.id)
        return started

    with monkeypatch.context() as patch:
        patch.setattr(execution, "start_container", start_and_close)
        service.start(session, "hello")


def _close_after(*lines: str) -> ClosesAt:
    def act(lifecycle: Lifecycle, _: pytest.MonkeyPatch, close: Close) -> None:
        service, session, execution, *_rest = lifecycle
        service.start(session, "hello")
        execution.lines = list(lines)
        execution.interrupt = True
        with suppress(ConnectionError):
            service.consume_logs(session.id)
        close(service, session.id)

    return act


CLOSED = {
    "starting": (_close_while_it_starts, SessionState.PROVISIONING),
    "silent": (_close_after("id\n"), SessionState.RUNNING),
    "paused": (_close_after("id\n", "quota\n"), SessionState.PAUSED_LIMIT),
    "waiting": (_close_after("id\n", "wait\n"), SessionState.WAITING_INPUT),
}


@pytest.mark.parametrize("closed", tuple(product(CLOSED.values(), CLOSING)))
def test_after_a_restart_only_the_saved_action_touches_a_session_that_is_being_closed(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
    closed: tuple[tuple[ClosesAt, SessionState], Close],
) -> None:
    service, session, execution, clock, _ = lifecycle
    (close_at, state), close = closed
    close_at(lifecycle, monkeypatch, close)
    execution.released.clear()
    log_readers(service).clear()
    before = service.get_session(session.id)
    assert (before.state, before.is_closing) == (state, True)
    asked: list[str] = []

    def record(name: str) -> None:
        call = getattr(execution, name)

        def recorded(*args: object) -> object:
            asked.append(name)
            return call(*args)

        monkeypatch.setattr(execution, name, recorded)

    for name in CHANGES_CONTAINERS:
        record(name)
    service = after_a_restart(service, stored_session[0])
    StartupReconciler(service, execution).reconcile()
    record("is_available")
    scheduler, cleanup = LimitScheduler(service, clock), ContainerCleanup(service)
    for _ in range(400):
        clock.offset += timedelta(seconds=55)
        scheduler.tick()
        cleanup.stop_unneeded()
        cleanup.remove_finished()

    assert asked == []
    assert service.get_session(session.id) == before
    log_readers(service).clear()
    service.waiting_actions.carry_out_waiting()
    run_jobs(service)
    works = state in (SessionState.PROVISIONING, SessionState.RUNNING)
    is_cancelled = works or close is SessionService.cancel
    after = service.get_session(session.id)
    assert after.state is (SessionState.CANCELLED if is_cancelled else state)
    assert (after.archived_at is None) == (close is SessionService.cancel)


def test_a_cancel_that_is_sent_twice_is_carried_out_once(lifecycle: Lifecycle) -> None:
    service, session, _, _, _ = lifecycle
    service.start(session, "hello")
    log_readers(service).clear()

    assert service.cancel(session.id).cancelling
    assert service.cancel(session.id).cancelling
    service.waiting_actions.carry_out_waiting()

    assert len(log_readers(service)) == 1
    run_jobs(service)
    history = [event.payload_json for event in service.events_after(session.id, 0)]
    assert sum('"cancelled"' in entry for entry in history) == 1


def test_a_repeated_cancel_does_not_hurry_a_cancel_that_failed(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    log_readers(service).clear()
    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", _time_out)
        service.cancel(session.id)
        run_jobs(service)

    assert service.cancel(session.id).cancelling
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.RUNNING

    service.waiting_actions.carry_out_waiting()
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.CANCELLED


def test_a_cancel_is_answered_at_once_while_the_container_starts(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    start = execution.start_container
    answered: list[Session] = []

    def cancel() -> None:
        answered.append(service.cancel(session.id))

    def cancel_too_early(spec: ContainerSpec) -> str:
        return start(after_the_last_look(spec, cancel))

    monkeypatch.setattr(execution, "start_container", cancel_too_early)
    assert service.start(session, "hello").cancelling

    assert [(one.state, one.cancelling) for one in answered] == [(SessionState.PROVISIONING, True)]
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert execution.stopped == ["1"]


@pytest.mark.parametrize("launch", [_first_start, _reply, _limit_resume])
def test_a_cancel_before_the_last_look_starts_no_agent(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    before = len(execution.launched)
    start = execution.start_container

    def cancel_first(spec: ContainerSpec) -> str:
        service.cancel(session.id)
        return start(spec)

    monkeypatch.setattr(execution, "start_container", cancel_first)
    launch(lifecycle)
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert len(execution.launched) == before


def _network_reports(service: SessionService, session: Session) -> int:
    kinds = [event.kind for event in service.events_after(session.id, 0)]
    return kinds.count("network_blocked")


def _refuse_to_save_a_running_session(monkeypatch: pytest.MonkeyPatch) -> None:
    update = SqliteSessionRepository.update_session

    def refuse(repository: SqliteSessionRepository, session: Session) -> None:
        if session.state is SessionState.RUNNING:
            raise sqlite3.OperationalError("database is locked")
        update(repository, session)

    monkeypatch.setattr(SqliteSessionRepository, "update_session", refuse)


def _time_out(_: str) -> None:
    raise NodeTimeoutError


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_a_cancel_stops_a_container_that_could_be_neither_saved_nor_stopped(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    stop = execution.stop_container

    def stop_only_the_old(container_id: str) -> None:
        if container_id == str(len(execution.launched)):
            raise NodeTimeoutError
        stop(container_id)

    with monkeypatch.context() as patch:
        _refuse_to_save_a_running_session(patch)
        cancel = CancelDuringLaunch(service, execution, patch)
        start = execution.start_container

        def start_and_lose(spec: ContainerSpec) -> str:
            container_id = start(spec)
            patch.setattr(execution, "stop_container", stop_only_the_old)
            return container_id

        patch.setattr(execution, "start_container", start_and_lose)
        with suppress(NodeUnavailableError):
            launch(lifecycle)
        cancel.thread.join(5)

    launched = str(len(execution.launched))
    assert [type(error) for error in cancel.refused] == [NodeUnavailableError]
    assert service.get_session(session.id).state is not SessionState.CANCELLED

    execution.blocked = BLOCKED
    assert cancel_now(service, session.id).state is SessionState.CANCELLED
    assert execution.stopped[-1] == launched
    assert execution.released.count(launched) == 1
    assert _network_reports(service, session) == 1


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_the_next_resume_stops_a_container_that_could_be_neither_saved_nor_stopped(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    start = execution.start_container

    def start_and_lose(spec: ContainerSpec) -> str:
        patch.setattr(execution, "stop_container", _time_out)
        return start(spec)

    with monkeypatch.context() as patch:
        _refuse_to_save_a_running_session(patch)
        patch.setattr(execution, "start_container", start_and_lose)
        with suppress(NodeUnavailableError):
            launch(lifecycle)
    assert len(execution.launched) == 2
    before = len(execution.stopped)
    execution.blocked = BLOCKED

    assert launch(lifecycle).container_id == "3"
    assert execution.stopped[before:] == ["2"]
    assert execution.released.count("2") == 1
    assert _network_reports(service, session) == 1


def test_a_failed_start_does_not_replace_a_cancel(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle

    def fail(spec: ContainerSpec) -> str:
        assert spec.may_start()
        raise RuntimeError("no such image")

    monkeypatch.setattr(execution, "start_container", fail)
    cancel = CancelDuringLaunch(service, execution, monkeypatch)

    service.start(session, "hello")
    cancel.thread.join(5)

    assert service.get_session(session.id).state is SessionState.CANCELLED


@CLOSES
@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_no_container_starts_after_the_session_was_closed_while_the_old_one_stops(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch, close: Close
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    listed = execution.list_managed_containers

    def close_meanwhile() -> list[ContainerInfo]:
        monkeypatch.setattr(execution, "list_managed_containers", listed)
        close(service, session.id)
        return listed()

    monkeypatch.setattr(execution, "list_managed_containers", close_meanwhile)

    assert launch(lifecycle).is_closing
    assert len(execution.launched) == 1
    run_jobs(service)
    ended = service.get_session(session.id)
    assert (ended.is_closing, len(execution.launched)) == (False, 1)
    assert (ended.state is SessionState.CANCELLED) == (close is SessionService.cancel)


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_no_container_starts_while_a_cancel_is_under_way(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    listed = execution.list_managed_containers
    tried: list[Launch] = []

    def launch_meanwhile() -> list[ContainerInfo]:
        monkeypatch.setattr(execution, "list_managed_containers", listed)
        with suppress(AssertionError, ValueError):
            launch(lifecycle)
        tried.append(launch)
        return listed()

    monkeypatch.setattr(execution, "list_managed_containers", launch_meanwhile)

    assert cancel_now(service, session.id).state is SessionState.CANCELLED
    assert tried == [launch]
    assert len(execution.launched) == 1


@pytest.mark.parametrize("code", [0, 1, 137])
def test_a_cancel_during_the_final_container_check_stays(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, code: int
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n"]
    inspect = execution.inspect_container

    def cancel(container_id: str) -> ContainerInfo:
        cancel_now(service, session.id)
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
            cancel_now(service, session.id)
    else:
        cancel_now(service, session.id)

    assert service.get_session(session.id).state == state


def test_a_cancel_says_so_when_podman_does_not_answer(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.available = False

    with pytest.raises(NodeUnavailableError):
        cancel_now(service, session.id)

    execution.available = True
    assert cancel_now(service, session.id).state is SessionState.CANCELLED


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
            cancel_now(service, session.id)

    cancel = Thread(target=refuse_cancel)

    def fail_stop(_: str) -> None:
        stopping.set()
        assert read.wait(5)
        raise RuntimeError("Cannot connect to Podman")

    def fail_release(_: str) -> None:
        raise RuntimeError("Cannot connect to Podman")

    def cancel_meanwhile(container_id: str) -> ContainerInfo:
        execution.exited.clear()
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
    assert cancel_now(service, session.id).state is SessionState.CANCELLED

    kinds = [event.kind for event in service.events_after(session.id, 0)]
    assert "network_blocked" in kinds


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_no_container_starts_once_a_cancel_has_finished(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    cancelled: list[Session] = []
    sent = Event()

    def cancel_first() -> None:
        if not sent.is_set():
            sent.set()
            cancelled.append(cancel_now(service, session.id))

    before_waiting(monkeypatch, cancel_first)

    assert launch(lifecycle).state is SessionState.CANCELLED
    assert [session.state for session in cancelled] == [SessionState.CANCELLED]
    assert len(execution.launched) == 1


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
            cancel_now(service, session.id)

    assert cancel_now(service, session.id).state is SessionState.CANCELLED


@pytest.mark.parametrize("stop_fails", [False, True])
def test_a_cancel_sent_while_the_session_is_being_stopped_still_wins(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, *, stop_fails: bool
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    stopping, release = Event(), Event()
    stop = execution.stop_container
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

    def let_the_other_stop() -> None:
        if current_thread() is cancel:
            release.set()

    stalled = Thread(target=stop_stalled)
    cancel = Thread(target=lambda: ended.append(cancel_now(service, session.id)))
    monkeypatch.setattr(execution, "stop_container", slow_stop)
    before_waiting(monkeypatch, let_the_other_stop)
    stalled.start()
    assert stopping.wait(5)
    cancel.start()
    stalled.join(5)
    cancel.join(5)

    assert [result.state for result in ended] == [SessionState.CANCELLED]
    stored = service.get_session(session.id)
    assert (stored.state, stored.stop) == (SessionState.CANCELLED, None)


def test_an_outage_is_recorded_without_asking_podman(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    asked: list[str] = []
    monkeypatch.setattr(execution, "stop_container", asked.append)
    monkeypatch.setattr(execution, "release_network", asked.append)

    service.hold_for_problem(service.get_session(session.id), NodeUnavailableError())

    assert asked == []
    assert service.get_session(session.id).ending


def test_a_cancel_whose_work_another_cancel_has_just_done_succeeds(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    waiting = Event()
    ended: list[Session] = []
    second = Thread(target=lambda: ended.append(cancel_now(service, session.id)))
    stop = execution.stop_container

    def signal() -> None:
        if current_thread() is second:
            waiting.set()

    def cancel_again_and_stop(container_id: str) -> None:
        second.start()
        assert waiting.wait(5)
        stop(container_id)

    before_waiting(monkeypatch, signal)
    monkeypatch.setattr(execution, "stop_container", cancel_again_and_stop)

    ended.append(cancel_now(service, session.id))
    second.join(5)

    assert [result.state for result in ended] == [SessionState.CANCELLED] * 2
    assert execution.stopped == ["1"]
    with pytest.raises(InvalidTransitionError):
        cancel_now(service, session.id)


@pytest.mark.parametrize(
    ("lines", "ended"),
    [
        (["id\n"], SessionState.RUNNING),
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

    def refuse(_: str) -> None:
        raise RuntimeError("podman stop failed")

    def cancel() -> None:
        with suppress(RuntimeError):
            cancel_now(service, session.id)
        settled.set()

    def signal() -> None:
        if current_thread() is canceller:
            settled.set()

    canceller = Thread(target=cancel)
    holding = SessionTurns.holding

    @contextmanager
    def cancel_meanwhile(turns: SessionTurns, session_id: UUID) -> Generator[None]:
        with holding(turns, session_id):
            if current_thread() is not canceller:
                canceller.start()
                assert settled.wait(5)
            yield

    before_waiting(monkeypatch, signal)
    if not stops:
        monkeypatch.setattr(execution, "stop_container", refuse)
    monkeypatch.setattr(SessionTurns, "holding", cancel_meanwhile)

    service.hold_for_problem(service.get_session(session.id), NodeUnavailableError())
    canceller.join(5)

    assert service.get_session(session.id).state is ended
    assert execution.stopped == (["1"] if stops else [])


def test_a_cancel_already_sent_wins_over_a_clean_exit(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "done\n"]
    read: list[Session] = []
    sent = Event()

    def read_the_exit_first() -> None:
        if not sent.is_set():
            sent.set()
            read.append(service.consume_logs(session.id))

    before_waiting(monkeypatch, read_the_exit_first)

    assert cancel_now(service, session.id).state is SessionState.CANCELLED
    assert [session.state for session in read] == [SessionState.RUNNING]
    assert execution.stopped == ["1"]
