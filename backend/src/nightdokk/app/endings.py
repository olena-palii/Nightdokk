from collections.abc import Callable, Generator
from contextlib import contextmanager
from threading import Condition
from uuid import UUID

from nightdokk.app.containers import released_network, stop_or_try_again
from nightdokk.app.stops import Stopped, can_cancel
from nightdokk.core.models import NetworkBlockedPayload, Session
from nightdokk.core.ports import ContainerSpec, ExecutionNodePort, NodeUnavailableError
from nightdokk.core.state_machine import InvalidTransitionError, SessionState

LAUNCH_WAIT_SECONDS = 60

type Reason = str | Stopped | None
type Outcome = tuple[SessionState, Reason]
type End = Callable[[UUID, SessionState, Reason, Callable[[Session], bool]], Session]


class Endings:
    def __init__(self) -> None:
        self._under_way: set[UUID] = set()
        self._launches: set[UUID] = set()
        self._unsaved: dict[UUID, str] = {}
        self._cancels: list[UUID] = []
        self._changed = Condition()

    def __contains__(self, session_id: UUID) -> bool:
        return session_id in self._under_way

    def claim(self, session_id: UUID) -> bool:
        with self._changed:
            if session_id in self._launches:
                return False
            self._under_way.add(session_id)
            return True

    def begin_launch(self, session_id: UUID) -> None:
        with self._changed:
            self._launches.add(session_id)

    @contextmanager
    def launching(self, session_id: UUID) -> Generator[None]:
        try:
            yield
        finally:
            with self._changed:
                self._launches.discard(session_id)
                self._changed.notify_all()

    def start_container(self, execution: ExecutionNodePort, spec: ContainerSpec) -> None:
        container_id = execution.start_container(spec)
        with self._changed:
            self._unsaved[spec.session_id] = container_id

    def with_unsaved_container(self, session: Session) -> Session:
        with self._changed:
            container_id = self._unsaved.get(session.id, session.container_id)
        return session.validated_copy(container_id=container_id)

    def forget_container(self, session_id: UUID) -> None:
        with self._changed:
            self._unsaved.pop(session_id, None)

    def stop_container(
        self, execution: ExecutionNodePort, session: Session
    ) -> tuple[Session, NetworkBlockedPayload | None]:
        stopped = self.with_unsaved_container(session)
        stop_or_try_again(execution, stopped.container_id)
        if stopped.container_id == session.container_id:
            return session, None
        self.forget_container(session.id)
        return stopped, released_network(execution, stopped)

    def wait_for_launch(self, session_id: UUID) -> None:
        with self._changed:
            if not self._changed.wait_for(
                lambda: session_id not in self._launches, LAUNCH_WAIT_SECONDS
            ):
                raise NodeUnavailableError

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
