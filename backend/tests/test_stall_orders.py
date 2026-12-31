from collections.abc import Callable
from contextlib import suppress
from threading import Event, Thread, current_thread
from uuid import UUID

import pytest

from nightdokk.app import session_turns
from nightdokk.app.session_turns import Outlasts, SessionTurns
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import Session, StopKind
from nightdokk.core.ports import NodeUnavailableError
from nightdokk.core.state_machine import SessionState
from support import Lifecycle

LET_THE_READER_SAVE_SECONDS = 0.5


@pytest.fixture
def reader(lifecycle: Lifecycle) -> Thread:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["tool\n"]
    execution.interrupt = True

    def read_log() -> None:
        with suppress(OSError, RuntimeError, ValueError):
            service.consume_logs(session.id)

    return Thread(target=read_log)


def _tool_calls(service: SessionService, session: Session) -> int:
    kinds = [event.kind for event in service.events_after(session.id, 0)]
    return kinds.count("tool_call")


def test_a_tool_call_before_the_stall_check_is_saved_and_keeps_the_session(
    lifecycle: Lifecycle, reader: Thread
) -> None:
    service, session, execution, _, _ = lifecycle
    reader.start()
    reader.join(5)

    service.stop(session.id, StopKind.STALLED, lambda current: current.open_tool_calls == 0)

    assert _tool_calls(service, session) == 1
    assert execution.stopped == []
    assert service.get_session(session.id).state is SessionState.RUNNING


def test_no_tool_call_is_saved_between_the_stall_check_and_the_stop(
    lifecycle: Lifecycle, reader: Thread
) -> None:
    service, session, execution, _, _ = lifecycle

    def is_silent(current: Session) -> bool:
        reader.start()
        reader.join(LET_THE_READER_SAVE_SECONDS)
        return current.open_tool_calls == 0

    ended = service.stop(session.id, StopKind.STALLED, is_silent)
    reader.join(5)

    assert ended.state is SessionState.FAILED
    assert execution.stopped == ["1"]
    assert _tool_calls(service, session) == 0


def test_no_tool_call_is_saved_while_a_stalled_session_is_being_stopped(
    lifecycle: Lifecycle, reader: Thread, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    stop = execution.stop_container

    def read_and_stop(container_id: str) -> None:
        reader.start()
        reader.join(5)
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", read_and_stop)

    assert service.stop(session.id, StopKind.STALLED).state is SessionState.FAILED
    assert _tool_calls(service, session) == 0


def test_a_finished_turn_that_waits_for_a_cleanup_is_saved_before_a_stall_check(
    lifecycle: Lifecycle, reader: Thread, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    execution.lines = ["id\n", "done\n"]
    monkeypatch.setattr(session_turns, "LAUNCH_WAIT_SECONDS", 0.3)
    wait = SessionTurns.wait_for_turn
    cleaned = Event()

    def stop_stalled() -> None:
        with suppress(NodeUnavailableError):
            service.stop(session.id, StopKind.STALLED)

    stop = Thread(target=stop_stalled)
    waiting = {stop: Event(), reader: Event()}

    def let_the_stop_wake_first(
        turns: SessionTurns, session_id: UUID, ready: Callable[[], bool], outlasts: Outlasts
    ) -> None:
        checks: list[bool] = []

        def ready_later() -> bool:
            if current_thread() is reader and cleaned.is_set() and not checks:
                checks.append(ready())
                return False
            return ready()

        waiting[current_thread()].set()
        wait(turns, session_id, ready_later, outlasts)

    def clean_up(_: Session) -> None:
        for other, waits in waiting.items():
            other.start()
            assert waits.wait(5)
        cleaned.set()

    monkeypatch.setattr(SessionTurns, "wait_for_turn", let_the_stop_wake_first)
    service.change_containers(session.id, clean_up)
    stop.join(5)
    reader.join(5)

    assert service.get_session(session.id).state is SessionState.COMPLETED
