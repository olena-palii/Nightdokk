from collections.abc import Callable, Generator
from contextlib import contextmanager
from threading import Condition
from uuid import UUID

from nightdokk.app.stops import Stopped, can_cancel
from nightdokk.core.models import Session
from nightdokk.core.ports import NodeUnavailableError
from nightdokk.core.state_machine import InvalidTransitionError, SessionState

LAUNCH_WAIT_SECONDS = 60

type Reason = str | Stopped | None
type Outcome = tuple[SessionState, Reason]
type End = Callable[[UUID, SessionState, Reason, Callable[[Session], bool]], Session]


class Endings:
    def __init__(self) -> None:
        self._under_way: set[UUID] = set()
        self._changing_containers: set[UUID] = set()
        self._cancels: list[UUID] = []
        self._changed = Condition()

    def __contains__(self, session_id: UUID) -> bool:
        return session_id in self._under_way

    def claim(self, session_id: UUID) -> bool:
        with self._changed:
            if session_id in self._changing_containers:
                return False
            self._under_way.add(session_id)
            return True

    def _is_free(self, session_id: UUID) -> bool:
        return session_id not in self._changing_containers and not self.ends(session_id)

    def begin_container_change(self, session_id: UUID) -> bool:
        with self._changed:
            if not self._is_free(session_id):
                return False
            self._changing_containers.add(session_id)
            return True

    @contextmanager
    def changing_containers(self, session_id: UUID) -> Generator[None]:
        try:
            yield
        finally:
            with self._changed:
                self._changing_containers.discard(session_id)
                self._changed.notify_all()

    @contextmanager
    def changing_if_free(self, session_id: UUID) -> Generator[bool]:
        if not self.begin_container_change(session_id):
            yield False
            return
        with self.changing_containers(session_id):
            yield True

    def _wait_for(self, ready: Callable[[], bool]) -> None:
        with self._changed:
            if not self._changed.wait_for(ready, LAUNCH_WAIT_SECONDS):
                raise NodeUnavailableError

    def wait_for_launch(self, session_id: UUID) -> None:
        self._wait_for(lambda: session_id not in self._changing_containers)

    def wait_until_free(self, session_id: UUID) -> None:
        self._wait_for(lambda: self._is_free(session_id))

    def wait_until_settled(self, session_id: UUID) -> None:
        with self._changed:
            self._changed.wait_for(lambda: not self.ends(session_id))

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

    def ends(self, session_id: UUID) -> bool:
        return session_id in self or self.is_cancelled(session_id)

    def allows_reading(self, session: Session) -> bool:
        return session.state == SessionState.RUNNING and not self.ends(session.id)

    def outcome(self, session_id: UUID, state: SessionState, error: Reason) -> Outcome:
        return (SessionState.CANCELLED, None) if self.is_cancelled(session_id) else (state, error)

    def claim_hold(self, session: Session, expected: SessionState) -> bool:
        return session.state == expected and session.id not in self and self.claim(session.id)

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
                self._changed.notify_all()
