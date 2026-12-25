from collections.abc import Callable, Generator
from contextlib import contextmanager
from threading import Condition
from uuid import UUID

from nightdokk.app.stops import Stopped, can_cancel
from nightdokk.core.models import Session
from nightdokk.core.state_machine import InvalidTransitionError, SessionState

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
        with self._changed:
            self._under_way.add(session_id)

    def discard(self, session_id: UUID) -> None:
        with self._changed:
            self._under_way.discard(session_id)
            self._changed.notify_all()

    def wait(self, session_id: UUID) -> None:
        with self._changed:
            self._changed.wait_for(lambda: session_id not in self._under_way)

    def is_cancelled(self, session_id: UUID) -> bool:
        with self._changed:
            return session_id in self._cancels

    def allows_reading(self, session: Session) -> bool:
        ending = session.id in self or self.is_cancelled(session.id)
        return session.state == SessionState.RUNNING and not ending

    def outcome(self, session_id: UUID, state: SessionState, error: Reason) -> Outcome:
        return (SessionState.CANCELLED, None) if self.is_cancelled(session_id) else (state, error)

    def claim_hold(self, session: Session, expected: SessionState) -> bool:
        if session.state != expected or session.id in self:
            return False
        self.add(session.id)
        return True

    @contextmanager
    def finishing(self, session_id: UUID) -> Generator[None]:
        try:
            yield
        finally:
            self.discard(session_id)

    def cancel(self, session_id: UUID, end: End, read: Callable[[UUID], Session]) -> Session:
        can_cancel(read(session_id))
        with self._changed:
            self._cancels.append(session_id)
        try:
            while True:
                session = end(session_id, SessionState.CANCELLED, None, can_cancel)
                if session.state == SessionState.CANCELLED:
                    return session
                self.wait(session_id)
        except InvalidTransitionError:
            session = read(session_id)
            if session.state != SessionState.CANCELLED:
                raise
            return session
        finally:
            with self._changed:
                self._cancels.remove(session_id)
