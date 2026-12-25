import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from uuid import UUID

import pytest

from demo.fakes import FakeClock
from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import NetworkBlockedPayload, StopKind
from nightdokk.core.state_machine import SessionState
from support import Lifecycle

QUIET = timedelta(minutes=20)


@pytest.mark.parametrize(
    ("line", "kind"),
    [("signed out", StopKind.SIGN_IN), ("overspent", StopKind.COST_LIMIT)],
)
def test_a_provider_signal_stops_the_session_with_its_reason(
    lifecycle: Lifecycle, line: str, kind: StopKind
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", f"{line}\n"]
    stopped = service.consume_logs(session.id)
    assert stopped.state is SessionState.FAILED
    assert stopped.stop is not None
    assert (stopped.stop.number, stopped.stop.kind, stopped.stop.acknowledged) == (1, kind, False)


def test_a_time_limit_stop_ends_the_running_session(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    stopped = service.stop(session.id, StopKind.TIME_LIMIT)
    assert execution.stopped == ["1"]
    assert stopped.state is SessionState.FAILED
    assert stopped.error_message == "The time limit was reached"
    assert stopped.stop is not None
    assert stopped.stop.kind is StopKind.TIME_LIMIT


def _wait(stalls: LimitScheduler, clock: FakeClock, length: timedelta) -> None:
    target = clock.offset + length
    while clock.offset < target:
        clock.offset += timedelta(seconds=30)
        stalls.tick()


def test_a_turn_silent_for_20_minutes_is_stalled(lifecycle: Lifecycle) -> None:
    service, session, _, clock, _ = lifecycle
    stalls = LimitScheduler(service, clock, lambda _: None)
    service.start(session, "hello")
    stalls.tick()
    _wait(stalls, clock, QUIET - timedelta(seconds=30))
    assert service.get_session(session.id).state is SessionState.RUNNING
    _wait(stalls, clock, timedelta(seconds=30))
    stopped = service.get_session(session.id)
    assert stopped.state is SessionState.FAILED
    assert stopped.stop is not None
    assert stopped.stop.kind is StopKind.STALLED


def test_a_running_tool_call_is_never_stalled(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    stalls = LimitScheduler(service, clock, lambda _: None)
    service.start(session, "hello")
    execution.interrupt = True
    execution.lines = ["id\n", "tool\n"]
    with pytest.raises(ConnectionError):
        service.consume_logs(session.id)
    _wait(stalls, clock, timedelta(hours=3))
    assert service.get_session(session.id).state is SessionState.RUNNING
    execution.lines = ["id\n", "tool\n", "tool done\n"]
    with pytest.raises(ConnectionError):
        service.consume_logs(session.id)
    _wait(stalls, clock, QUIET)
    assert service.get_session(session.id).state is SessionState.FAILED


def test_a_sleeping_laptop_does_not_stall_a_session(lifecycle: Lifecycle) -> None:
    service, session, _, clock, _ = lifecycle
    stalls = LimitScheduler(service, clock, lambda _: None)
    service.start(session, "hello")
    stalls.tick()
    clock.offset = timedelta(hours=1)
    stalls.tick()
    assert service.get_session(session.id).state is SessionState.RUNNING
    _wait(stalls, clock, QUIET)
    assert service.get_session(session.id).state is SessionState.FAILED


def test_output_between_the_scan_and_the_stop_keeps_the_session_running(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    stalls = LimitScheduler(service, clock, lambda _: None)
    service.start(session, "hello")
    stalls.tick()
    _wait(stalls, clock, QUIET - timedelta(seconds=30))
    execution.interrupt = True
    execution.lines = ["id\n"]
    arrived: list[UUID] = []

    def answer_after_new_output() -> bool:
        with pytest.raises(ConnectionError):
            service.consume_logs(session.id)
        arrived.append(session.id)
        return True

    monkeypatch.setattr(execution, "is_available", answer_after_new_output)
    _wait(stalls, clock, timedelta(seconds=30))

    assert arrived == [session.id]
    assert service.get_session(session.id).state is SessionState.RUNNING
    assert execution.stopped == []


def test_a_stop_is_acknowledged_once_and_an_outdated_number_is_refused(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["signed out\n"]
    service.consume_logs(session.id)
    with pytest.raises(ValueError, match="current stop"):
        service.acknowledge_stop(session.id, 2)
    acknowledged = service.acknowledge_stop(session.id, 1)
    assert acknowledged.stop is not None
    assert acknowledged.stop.acknowledged


def _write_lock_is_free(database: Path) -> bool:
    def probe() -> bool:
        conn = sqlite3.connect(database, timeout=0)
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.rollback()
            return True
        except sqlite3.OperationalError:
            return False
        finally:
            conn.close()

    with ThreadPoolExecutor(1) as pool:
        return pool.submit(probe).result()


def test_no_container_command_runs_while_the_write_lock_is_held(
    lifecycle: Lifecycle, tmp_path: Path
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    free: list[bool] = []
    stop_container, release_network = execution.stop_container, execution.release_network

    def stop(container_id: str) -> None:
        free.append(_write_lock_is_free(tmp_path / "test.db"))
        stop_container(container_id)

    def release(container_id: str) -> NetworkBlockedPayload | None:
        free.append(_write_lock_is_free(tmp_path / "test.db"))
        return release_network(container_id)

    execution.stop_container = stop
    execution.release_network = release
    ended = service.stop(session.id, StopKind.STALLED)
    assert ended.stop is not None
    assert free == [True, True]
