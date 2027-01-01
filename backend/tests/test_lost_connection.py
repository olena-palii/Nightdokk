from collections.abc import Callable
from datetime import timedelta
from threading import Event

import pytest

from demo.fakes import NOW, FakeConnection, FakeConnections, FakeProvider
from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.background import KeepChecking
from nightdokk.app.connections import ConnectionWatch
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.recovery import Hold, hold_for_connection
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import Session, StopKind
from nightdokk.core.ports import ContainerSpec
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, after_a_restart, cancel_now, log_readers, run_jobs

MINUTE = timedelta(minutes=1)


def _connections(service: SessionService) -> FakeConnections:
    connections = service.host.connections
    assert isinstance(connections, FakeConnections)
    return connections


def _read(lifecycle: Lifecycle, *lines: str) -> Session:
    service, session, execution, _, _ = lifecycle
    execution.lines = [f"{line}\n" for line in lines]
    return service.consume_logs(session.id)


def _lose(lifecycle: Lifecycle) -> Session:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    _connections(service).down = True
    lost = _read(lifecycle, "id", "tool", "tool done", "lost")
    assert lost.state is SessionState.PAUSED_LIMIT
    return lost


def _state(lifecycle: Lifecycle) -> SessionState:
    return lifecycle[0].get_session(lifecycle[1].id).state


def _problem(lifecycle: Lifecycle) -> str | None:
    problem = lifecycle[0].get_session(lifecycle[1].id).recovery.problem
    return None if problem is None else problem.kind


def _delay(session: Session, lifecycle: Lifecycle) -> timedelta:
    assert session.paused_limit is not None
    return session.paused_limit.resume_at - NOW - lifecycle[3].offset


def test_a_lost_connection_waits_a_weekend_and_continues_the_same_conversation(
    lifecycle: Lifecycle,
) -> None:
    service, _, execution, clock, _ = lifecycle
    _lose(lifecycle)
    assert _problem(lifecycle) == "no_connection"
    scheduler = LimitScheduler(service, clock)
    for _ in range(60):
        clock.offset += timedelta(hours=1)
        scheduler.tick()
    assert _state(lifecycle) is SessionState.PAUSED_LIMIT
    assert len(execution.launched) == 1

    _connections(service).down = False
    scheduler.tick()

    assert _state(lifecycle) is SessionState.RUNNING
    assert _problem(lifecycle) is None
    (_, resume, conversation, prompt) = execution.launched[-1].command
    assert (resume, conversation) == ("--resume", "provider-id")
    assert "check whether your last commit, push" in prompt


def test_it_continues_only_once_the_connection_has_held(lifecycle: Lifecycle) -> None:
    service, _, execution, clock, _ = lifecycle
    _lose(lifecycle)
    connections = _connections(service)
    connections.down, connections.steady = False, False
    scheduler = LimitScheduler(service, clock)
    scheduler.tick()
    assert _state(lifecycle) is SessionState.PAUSED_LIMIT
    assert _problem(lifecycle) == "no_connection"
    connections.steady = True
    scheduler.tick()
    assert _state(lifecycle) is SessionState.RUNNING
    assert len(execution.launched) == 2


def test_a_brief_wake_at_night_starts_no_agent(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, _, execution, clock, _ = lifecycle
    connection = FakeConnection()
    watch = ConnectionWatch(connection, {"codex": FakeProvider()}, clock, lambda job: job())
    _lose(lifecycle)
    scheduler = LimitScheduler(service, clock)
    for name in ("note_start", "check", "check_now", "holds", "broke_since"):
        monkeypatch.setattr(service.host.connections, name, getattr(watch, name))
    checks = KeepChecking(service, service.host.connections)
    for _ in range(10):
        clock.sleep(timedelta(minutes=20))
        for _ in range(45):
            checks.tick()
            scheduler.tick()
            clock.offset += timedelta(seconds=1)
    assert len(execution.launched) == 1
    for _ in range(30):
        checks.tick()
        scheduler.tick()
        clock.offset += timedelta(seconds=1)
    assert len(execution.launched) == 2


def test_a_connection_that_breaks_before_the_start_keeps_the_session_waiting(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, *_ = lifecycle
    paused = _lose(lifecycle)
    connections = _connections(service)
    connections.down = False
    stop_all = service.containers.stop_all

    def sleep_meanwhile(session_id: object, ended: str | None = None) -> None:
        stop_all(session.id, ended=ended)
        connections.steady = False

    monkeypatch.setattr(service.containers, "stop_all", sleep_meanwhile)
    LimitScheduler(service, lifecycle[3]).tick()
    assert service.get_session(session.id) == paused
    assert len(execution.launched) == 1


def test_a_check_without_an_answer_at_the_start_keeps_the_session_waiting(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, clock, _ = lifecycle
    paused = _lose(lifecycle)
    connections = _connections(service)
    connections.down, connections.checking = False, True
    LimitScheduler(service, clock).tick()
    assert service.get_session(session.id) == paused
    assert len(execution.launched) == 1
    assert connections.looked == []


def test_a_break_found_by_the_look_at_the_start_keeps_the_session_waiting(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, _, execution, clock, _ = lifecycle
    _lose(lifecycle)
    connections = _connections(service)
    connections.down = False
    monkeypatch.setattr(connections, "check_now", _fails_the_next_look(connections))
    LimitScheduler(service, clock).tick()
    assert _state(lifecycle) is SessionState.PAUSED_LIMIT
    assert len(execution.launched) == 1


def test_tries_without_progress_come_less_often_and_never_end(lifecycle: Lifecycle) -> None:
    session = lifecycle[1].validated_copy(provider_session_id="provider-id")
    delays: list[timedelta] = []
    for _ in range(2000):
        held = hold_for_connection(session, "Could not connect", NOW)
        assert isinstance(held, Hold)
        delays.append(held.resume_at - NOW)
        session = session.validated_copy(recovery=held.recovery)
    assert delays[:6] == [minutes * MINUTE for minutes in (0, 1, 2, 4, 8, 15)]
    assert set(delays[6:]) == {15 * MINUTE}


def test_progress_makes_the_next_wait_short_again(lifecycle: Lifecycle) -> None:
    service, _, _, clock, _ = lifecycle
    _lose(lifecycle)
    _connections(service).down = False
    LimitScheduler(service, clock).tick()
    assert _delay(_read(lifecycle, "lost"), lifecycle) == MINUTE
    clock.offset += MINUTE
    LimitScheduler(service, clock).tick()
    assert _delay(_read(lifecycle, "tool", "lost"), lifecycle) == timedelta()


def test_a_usage_limit_waits_for_the_connection_too(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    assert _read(lifecycle, "id", "quota").state is SessionState.PAUSED_LIMIT
    connections = _connections(service)
    connections.down = True
    scheduler = LimitScheduler(service, clock)
    scheduler.tick()
    assert _problem(lifecycle) is None
    clock.offset = timedelta(minutes=6)
    scheduler.tick()
    assert _state(lifecycle) is SessionState.PAUSED_LIMIT
    assert _problem(lifecycle) == "no_connection"
    connections.down = False
    scheduler.tick()
    assert _state(lifecycle) is SessionState.RUNNING
    assert execution.launched[-1].command[-1] == "Continue the previous task."


@pytest.mark.parametrize("line", ["broken", "signed out"])
def test_a_refusal_right_after_a_break_fails_and_is_never_tried_again(
    lifecycle: Lifecycle, line: str
) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    _connections(service).broke_at = NOW + timedelta(days=1)
    assert _read(lifecycle, "id", "reconnecting", line).state is SessionState.FAILED
    for _ in range(3):
        clock.offset += timedelta(hours=1)
        LimitScheduler(service, clock).tick()
    assert _state(lifecycle) is SessionState.FAILED
    assert len(execution.launched) == 1


def _stay_silent(lifecycle: Lifecycle) -> None:
    service, _, _, clock, _ = lifecycle
    scheduler = LimitScheduler(service, clock)
    for _ in range(22):
        scheduler.tick()
        clock.offset += MINUTE


def _start_and_print_once(lifecycle: Lifecycle) -> None:
    service, session, execution, *_ = lifecycle
    service.start(session, "hello")
    execution.interrupt = True
    with pytest.raises(ConnectionError):
        _read(lifecycle, "id")
    execution.interrupt = False


def test_a_silent_agent_waits_if_the_connection_broke(lifecycle: Lifecycle) -> None:
    service, session, execution, *_ = lifecycle
    _start_and_print_once(lifecycle)
    connections = _connections(service)
    connections.broke_at, connections.steady = NOW + MINUTE, False
    _stay_silent(lifecycle)
    assert _state(lifecycle) is SessionState.PAUSED_LIMIT
    assert _problem(lifecycle) == "no_connection"
    assert execution.stopped == ["1"]
    assert service.get_session(session.id).stop is None


def _fails_the_next_look(connections: FakeConnections) -> Callable[[str], bool]:
    def look(_: str) -> bool:
        connections.broke_at, connections.steady = NOW + timedelta(hours=1), False
        return True

    return look


def test_a_silent_agent_waits_if_only_the_last_look_finds_the_break(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    _start_and_print_once(lifecycle)
    connections = _connections(lifecycle[0])
    monkeypatch.setattr(connections, "check_now", _fails_the_next_look(connections))
    _stay_silent(lifecycle)
    assert _state(lifecycle) is SessionState.PAUSED_LIMIT
    assert _problem(lifecycle) == "no_connection"


def test_a_silent_agent_is_not_stopped_while_a_check_has_no_answer(lifecycle: Lifecycle) -> None:
    _start_and_print_once(lifecycle)
    connections = _connections(lifecycle[0])
    connections.checking = True
    _stay_silent(lifecycle)
    assert _state(lifecycle) is SessionState.RUNNING
    connections.checking = False
    LimitScheduler(lifecycle[0], lifecycle[3]).restart_silence()
    _stay_silent(lifecycle)
    assert _state(lifecycle) is SessionState.FAILED


def test_a_silent_agent_without_a_break_stops_as_stalled(lifecycle: Lifecycle) -> None:
    _start_and_print_once(lifecycle)
    _connections(lifecycle[0]).broke_at = NOW - MINUTE
    _stay_silent(lifecycle)
    failed = lifecycle[0].get_session(lifecycle[1].id)
    assert failed.state is SessionState.FAILED
    assert failed.stop is not None and failed.stop.kind is StopKind.STALLED


def test_a_session_without_a_conversation_fails_with_the_message(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    service.start(session, "hello")
    failed = _read(lifecycle, "lost")
    assert failed.state is SessionState.FAILED
    assert failed.error_message == "Could not connect"


@pytest.mark.parametrize("end", ["cancel", "archive"])
def test_a_waiting_session_can_be_ended(lifecycle: Lifecycle, end: str) -> None:
    service, session, execution, clock, _ = lifecycle
    _lose(lifecycle)
    if end == "cancel":
        cancel_now(service, session.id)
    else:
        service.archive(session.id)
        run_jobs(service)
        assert service.get_session(session.id).archived_at is not None
    _connections(service).down = False
    for _ in range(3):
        clock.offset += timedelta(hours=1)
        LimitScheduler(service, clock).tick()
    ended = service.get_session(session.id)
    assert ended.state is (SessionState.CANCELLED if end == "cancel" else SessionState.PAUSED_LIMIT)
    assert len(execution.launched) == 1


def test_a_cancel_before_the_start_wins(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    _lose(lifecycle)
    connections = _connections(service)
    connections.down = False
    holds = connections.holds
    asked: list[str] = []

    def cancel_after_the_first_look(name: str) -> bool:
        if not asked:
            service.executor.accept_cancel(session.id)
        asked.append(name)
        return holds(name)

    monkeypatch.setattr(connections, "holds", cancel_after_the_first_look)
    LimitScheduler(service, clock).tick()
    run_jobs(service)
    service.executor.carry_out(session.id)
    assert asked
    assert _state(lifecycle) is SessionState.CANCELLED
    assert len(execution.launched) == 1


@pytest.mark.parametrize("closes", ["accept_cancel", "accept_archive"])
def test_a_cancel_or_archive_during_the_last_look_starts_no_agent(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, closes: str
) -> None:
    service, session, execution, clock, _ = lifecycle
    _lose(lifecycle)
    connections = _connections(service)
    connections.down = False

    def close_meanwhile(_: str) -> bool:
        getattr(service.executor, closes)(session.id)
        return True

    monkeypatch.setattr(connections, "check_now", close_meanwhile)
    LimitScheduler(service, clock).tick()
    assert service.get_session(session.id).is_closing
    assert len(execution.launched) == 1


def test_the_reason_changes_from_podman_to_the_connection(lifecycle: Lifecycle) -> None:
    service, _, execution, clock, _ = lifecycle
    _lose(lifecycle)
    connections = _connections(service)
    connections.down = False
    execution.available = False
    scheduler = LimitScheduler(service, clock)
    scheduler.tick(node_down=True)
    assert _problem(lifecycle) == "node_unavailable"
    connections.down = True
    clock.offset += MINUTE
    scheduler.tick(node_down=True)
    assert _problem(lifecycle) == "node_unavailable"
    execution.available = True
    scheduler.tick()
    assert _problem(lifecycle) == "no_connection"


def test_a_usage_limit_names_the_connection_until_it_has_held(lifecycle: Lifecycle) -> None:
    service, session, _, clock, _ = lifecycle
    service.start(session, "hello")
    _read(lifecycle, "id", "quota")
    connections = _connections(service)
    connections.steady = False
    clock.offset = timedelta(minutes=6)
    LimitScheduler(service, clock).tick()
    assert _state(lifecycle) is SessionState.PAUSED_LIMIT
    assert _problem(lifecycle) == "no_connection"


@pytest.mark.parametrize("closes", [None, "accept_cancel", "accept_archive"])
def test_a_usage_limit_names_the_connection_when_the_last_look_refuses(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, closes: str | None
) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    _read(lifecycle, "id", "quota")
    connections = _connections(service)
    clock.offset = timedelta(minutes=6)

    def lose(_: str) -> bool:
        connections.steady = False
        if closes is not None:
            getattr(service.executor, closes)(session.id)
        return True

    monkeypatch.setattr(connections, "check_now", lose)
    LimitScheduler(service, clock).tick()
    assert service.get_session(session.id).is_closing is (closes is not None)
    assert _problem(lifecycle) == ("no_connection" if closes is None else None)
    assert len(execution.launched) == 1


def test_the_clocks_are_noted_right_before_each_start(lifecycle: Lifecycle) -> None:
    service, session, _, clock, _ = lifecycle
    connections = _connections(service)
    service.start(session, "hello")
    assert connections.started == ["codex"]
    _read(lifecycle, "id", "lost")
    connections.steady = False
    LimitScheduler(service, clock).tick()
    assert connections.started == ["codex"]
    connections.steady = True
    LimitScheduler(service, clock).tick()
    assert connections.started == ["codex", "codex"]


def test_a_waiting_session_survives_a_restart_of_nightdokk(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, execution, clock, _ = lifecycle
    _lose(lifecycle)
    _connections(service).down = False
    restarted = after_a_restart(service, stored_session[0])
    LimitScheduler(restarted, clock).tick()
    assert restarted.get_session(session.id).state is SessionState.RUNNING
    assert "cut off" in execution.launched[-1].command[-1]


def test_the_reason_is_known_while_an_agent_reconnects_by_itself(lifecycle: Lifecycle) -> None:
    service, session, execution, *_ = lifecycle
    service.start(session, "hello")
    execution.interrupt = True
    for lines, expected in (
        (("id", "reconnecting"), "no_connection"),
        (("id", "reconnecting", "new noise"), "no_connection"),
        (("id", "reconnecting", "new noise", "tool"), None),
    ):
        with pytest.raises(ConnectionError):
            _read(lifecycle, *lines)
        assert _state(lifecycle) is SessionState.RUNNING
        assert _problem(lifecycle) == expected


def test_only_providers_with_open_work_are_checked(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    connections = _connections(service)
    checks = KeepChecking(service, connections)
    checks.tick()
    assert connections.checked == set()
    service.start(session, "hello")
    checks.tick()
    assert connections.checked == {"codex"}
    _read(lifecycle, "id", "lost")
    connections.checked.clear()
    connections.down = True
    checks.tick()
    assert connections.checked == {"codex"}


def test_a_failed_start_after_a_break_still_tells_the_agent_to_check(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, _, execution, clock, _ = lifecycle
    _lose(lifecycle)
    _connections(service).down = False

    def refuse(_: ContainerSpec) -> str:
        raise RuntimeError("no such image")

    scheduler = LimitScheduler(service, clock)
    with monkeypatch.context() as patch:
        patch.setattr(execution, "start_container", refuse)
        scheduler.tick()
    assert _problem(lifecycle) == "retrying"
    clock.offset += MINUTE
    log_readers(service).clear()
    scheduler.tick()
    assert _state(lifecycle) is SessionState.RUNNING
    assert "cut off" in execution.launched[-1].command[-1]


class _Stops(Event):
    def __init__(self, ticks: int) -> None:
        super().__init__()
        self._ticks = ticks

    def wait(self, timeout: float | None = None) -> bool:
        assert timeout == 1
        self._ticks -= 1
        return self._ticks < 0


def test_the_checks_go_on_every_second_after_one_fails(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = lifecycle[0]
    looks: list[set[str]] = []

    def fails_once(names: set[str]) -> None:
        looks.append(names)
        if len(looks) == 1:
            raise RuntimeError("no threads left")

    connections = _connections(service)
    monkeypatch.setattr(connections, "check", fails_once)
    KeepChecking(service, connections).run(_Stops(3))
    assert len(looks) == 3
