from collections.abc import Callable
from threading import Condition
from uuid import UUID

from nightdokk.app.stops import Stopped, can_cancel
from nightdokk.core.models import Session
from nightdokk.core.state_machine import SessionState

type Reason = str | Stopped | None
type Outcome = tuple[SessionState, Reason]
type End = Callable[[UUID, SessionState, Reason, Callable[[Session], bool]], Session]


class Endings:
    def __init__(self) -> None:
        self._under_way: set[UUID] = set()
        self._cancels: list[UUID] = []
        self._changed = Condition()

    def __contains__(self, session_id: UUID) -> bool:
        return session_id in self._under_way

    def add(self, session_id: UUID) -> None:
        self._under_way.add(session_id)

    def discard(self, session_id: UUID) -> None:
        with self._changed:
            self._under_way.discard(session_id)
            self._changed.notify_all()

    def wait(self, session_id: UUID) -> None:
        with self._changed:
            self._changed.wait_for(lambda: session_id not in self._under_way)

    def prevents_hold(self, session: Session, expected: SessionState) -> bool:
        return session.state != expected or session.id in self

    def outcome(self, session_id: UUID, state: SessionState, error: Reason) -> Outcome:
        return (SessionState.CANCELLED, None) if session_id in self._cancels else (state, error)

    def cancel(self, session_id: UUID, end: End, read: Callable[[UUID], Session]) -> Session:
        self._cancels.append(session_id)
        try:
            session = end(session_id, SessionState.CANCELLED, None, can_cancel)
            while session.state != SessionState.CANCELLED:
                self.wait(session_id)
                session = read(session_id)
                if session.state != SessionState.CANCELLED:
                    session = end(session_id, SessionState.CANCELLED, None, can_cancel)
            return session
        finally:
            self._cancels.remove(session_id)
