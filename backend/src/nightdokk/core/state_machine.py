from collections.abc import Mapping
from enum import StrEnum


class SessionState(StrEnum):
    QUEUED = "queued"
    PROVISIONING = "provisioning"
    RUNNING = "running"
    WAITING_INPUT = "waiting_input"
    PAUSED_LIMIT = "paused_limit"
    PAUSED_USER = "paused_user"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


TERMINAL_STATES: frozenset[SessionState] = frozenset(
    {
        SessionState.COMPLETED,
        SessionState.FAILED,
        SessionState.CANCELLED,
    }
)

WORKING_STATES: frozenset[SessionState] = frozenset(
    {
        SessionState.QUEUED,
        SessionState.PROVISIONING,
        SessionState.RUNNING,
    }
)

ALLOWED_TRANSITIONS: dict[SessionState, frozenset[SessionState]] = {
    SessionState.QUEUED: frozenset(
        {
            SessionState.PROVISIONING,
            SessionState.CANCELLED,
        }
    ),
    SessionState.PROVISIONING: frozenset(
        {
            SessionState.RUNNING,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.RUNNING: frozenset(
        {
            SessionState.WAITING_INPUT,
            SessionState.PAUSED_LIMIT,
            SessionState.PAUSED_USER,
            SessionState.COMPLETED,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.WAITING_INPUT: frozenset(
        {
            SessionState.RUNNING,
            SessionState.PAUSED_USER,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.PAUSED_LIMIT: frozenset(
        {
            SessionState.RUNNING,
            SessionState.PAUSED_USER,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.PAUSED_USER: frozenset(
        {
            SessionState.RUNNING,
            SessionState.CANCELLED,
        }
    ),
    SessionState.COMPLETED: frozenset({SessionState.RUNNING}),
    SessionState.FAILED: frozenset(),
    SessionState.CANCELLED: frozenset(),
}


class InvalidTransitionError(ValueError):
    def __init__(self, current: StrEnum, target: StrEnum) -> None:
        self.current = current
        self.target = target
        super().__init__(f"Invalid state transition: {current.value} -> {target.value}")


def checked_transition[S: StrEnum](table: Mapping[S, frozenset[S]], current: S, target: S) -> S:
    if target not in table[current]:
        raise InvalidTransitionError(current, target)
    return target


def transition(current: SessionState, target: SessionState, *, of_run: bool = True) -> SessionState:
    if current == SessionState.COMPLETED and not of_run:
        raise InvalidTransitionError(current, target)
    return checked_transition(ALLOWED_TRANSITIONS, current, target)
