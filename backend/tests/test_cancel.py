import sqlite3
from collections.abc import Callable
from contextlib import closing, suppress
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from threading import Event, Thread, current_thread
from uuid import UUID

import pytest

from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app import endings
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.containers import NetworkReleases
from nightdokk.app.endings import End, Endings, Reason
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.sessions import SessionService
from nightdokk.app.stops import can_cancel
from nightdokk.core.models import BlockedHost, NetworkBlockedPayload, Session, StopKind
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    NodeTimeoutError,
    NodeUnavailableError,
)
from nightdokk.core.state_machine import InvalidTransitionError, SessionState
from support import CancelDuringLaunch, Lifecycle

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
    clock.offset += timedelta(minutes=6)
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
    ended = service.get_session(session.id)
    assert (ended.state, ended.container_id) == (SessionState.CANCELLED, launched)
    assert execution.stopped[-1] == launched
    assert execution.released[-1] == launched
    assert "network_blocked" in [event.kind for event in service.events_after(session.id, 0)]


@pytest.mark.parametrize("launch", [_first_start, _reply, _limit_resume])
def test_a_cancel_is_refused_when_the_container_it_waited_for_does_not_stop(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    stop = execution.stop_container

    def stop_only_from_the_launch(container_id: str) -> None:
        if current_thread() is cancel.thread:
            raise NodeTimeoutError
        stop(container_id)

    with monkeypatch.context() as patch:
        cancel = CancelDuringLaunch(service, execution, patch)
        patch.setattr(execution, "stop_container", stop_only_from_the_launch)
        launch(lifecycle)
        cancel.thread.join(5)

    launched = str(len(execution.launched))
    running = service.get_session(session.id)
    assert [type(error) for error in cancel.refused] == [NodeUnavailableError]
    assert (running.state, running.container_id) == (SessionState.RUNNING, launched)
    assert service.cancel(session.id).state is SessionState.CANCELLED
    assert execution.stopped[-1] == launched


def test_a_cancel_is_refused_when_the_container_takes_too_long_to_start(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    monkeypatch.setattr(endings, "LAUNCH_WAIT_SECONDS", 0)
    start = execution.start_container

    def cancel_too_early(spec: ContainerSpec) -> str:
        with pytest.raises(NodeUnavailableError):
            service.cancel(session.id)
        return start(spec)

    monkeypatch.setattr(execution, "start_container", cancel_too_early)

    assert service.start(session, "hello").state is SessionState.RUNNING
    assert service.cancel(session.id).state is SessionState.CANCELLED


BLOCKED = NetworkBlockedPayload(hosts=(BlockedHost(host="example.com", count=1),), more_hosts=0)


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
    ended = service.cancel(session.id)
    assert (ended.state, ended.container_id) == (SessionState.CANCELLED, launched)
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
    execution.stopped.clear()
    execution.blocked = BLOCKED

    assert launch(lifecycle).container_id == "3"
    assert execution.stopped == ["2"]
    assert execution.released.count("2") == 1
    assert _network_reports(service, session) == 1


def test_a_session_that_ran_out_of_resumes_keeps_the_container_that_still_runs(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service, session, execution, clock, _ = lifecycle
    _prepare(lifecycle, _limit_resume)
    stop = execution.stop_container

    def stop_only_the_old(container_id: str) -> None:
        if container_id == "2":
            raise RuntimeError("podman stop failed")
        stop(container_id)

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", stop_only_the_old)
        _refuse_to_save_a_running_session(patch)
        for _ in range(7):
            clock.offset += timedelta(hours=1)
            LimitScheduler(service, clock, lambda _: None).tick()

    failed = service.get_session(session.id)
    assert (failed.state, failed.container_id) == (SessionState.FAILED, "2")
    assert len(execution.launched) == 2

    database = stored_session[0]
    BranchFetcher(
        sessions=SqliteSessionRepository(database),
        projects=SqliteProjectRepository(database),
        host=service.host,
        environment={},
    ).fetch(failed)
    assert execution.stopped[-1] == "2"


def test_a_failed_first_start_keeps_the_container_that_could_not_be_stopped(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    _refuse_to_save_a_running_session(monkeypatch)
    monkeypatch.setattr(execution, "stop_container", _time_out)

    with pytest.raises(NodeUnavailableError):
        service.start(session, "hello")

    failed = service.get_session(session.id)
    assert (failed.state, failed.container_id) == (SessionState.FAILED, "1")


def test_a_failed_start_does_not_replace_a_cancel(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle

    def fail(_: ContainerSpec) -> str:
        raise RuntimeError("no such image")

    monkeypatch.setattr(execution, "start_container", fail)
    cancel = CancelDuringLaunch(service, execution, monkeypatch)

    service.start(session, "hello")
    cancel.thread.join(5)

    assert service.get_session(session.id).state is SessionState.CANCELLED


@pytest.mark.parametrize("launch", [_reply, _limit_resume])
def test_no_container_starts_while_a_cancel_is_under_way(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Launch
) -> None:
    service, session, execution, _, _ = lifecycle
    _prepare(lifecycle, launch)
    stop = execution.stop_container

    def launch_meanwhile(container_id: str) -> None:
        monkeypatch.setattr(execution, "stop_container", stop)
        launch(lifecycle)
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", launch_meanwhile)

    assert service.cancel(session.id).state is SessionState.CANCELLED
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
