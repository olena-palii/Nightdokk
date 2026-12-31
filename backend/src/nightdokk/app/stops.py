from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

from nightdokk.core.models import Session, SessionStop, StopKind
from nightdokk.core.ports import ProviderEvent, ToolCallEvent, ToolResultEvent
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState, transition

STOP_MESSAGES: dict[StopKind, str] = {
    StopKind.SIGN_IN: "The provider is signed out",
    StopKind.TIME_LIMIT: "The time limit was reached",
    StopKind.COST_LIMIT: "The cost limit was reached",
    StopKind.STALLED: "No output for 20 minutes",
}
STALL_AFTER = timedelta(minutes=20)


@dataclass(frozen=True)
class Stopped:
    kind: StopKind
    message: str

    @classmethod
    def of(cls, kind: StopKind) -> "Stopped":
        return cls(kind, STOP_MESSAGES[kind])


class SessionArchivedError(ValueError):
    def __init__(self) -> None:
        super().__init__("The session is archived")


class StopOutdatedError(ValueError):
    def __init__(self, number: int) -> None:
        super().__init__(f"Stop {number} is not the session's current stop")


def is_stalled(session: Session, now: datetime, quiet_from: datetime) -> bool:
    quiet_since = max(session.last_activity_at or session.updated_at, quiet_from)
    return session.open_tool_calls == 0 and now - quiet_since >= STALL_AFTER


def acknowledged(session: Session, number: int) -> Session:
    if session.stop is None or session.stop.number != number:
        raise StopOutdatedError(number)
    return session.validated_copy(stop=session.stop.validated_copy(acknowledged=True))


def track_tool_calls(session: Session, event: ProviderEvent) -> Session:
    match event:
        case ToolCallEvent(running=True):
            change = 1
        case ToolResultEvent(count=count):
            change = -count
        case _:
            return session
    return session.validated_copy(open_tool_calls=max(0, session.open_tool_calls + change))


def while_running(still: Callable[[Session], bool]) -> Callable[[Session], bool]:
    return lambda session: session.state == SessionState.RUNNING and still(session)


def can_cancel(session: Session) -> bool:
    if session.archived_at is not None:
        raise SessionArchivedError
    transition(session.state, SessionState.CANCELLED)
    return True


def progress_changes(session: Session, state: SessionState, now: datetime) -> dict[str, object]:
    running = state == SessionState.RUNNING
    return {
        "state": state,
        "updated_at": now,
        "last_activity_at": now if running else session.last_activity_at,
        "open_tool_calls": 0 if running else session.open_tool_calls,
        "started_at": session.started_at or (now if running else None),
        "finished_at": now if state in TERMINAL_STATES else None,
    }


def stop_changes(session: Session, error: str | Stopped | None) -> dict[str, object]:
    if not isinstance(error, Stopped):
        return {"error_message": error, "stop_count": session.stop_count, "stop": session.stop}
    number = session.stop_count + 1
    return {
        "error_message": error.message,
        "stop_count": number,
        "stop": SessionStop(number=number, kind=error.kind),
    }
