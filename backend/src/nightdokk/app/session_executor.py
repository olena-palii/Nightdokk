from collections.abc import Callable
from uuid import UUID

from nightdokk.app import recovery
from nightdokk.app.containers import SessionContainers
from nightdokk.app.failed_starts import FailedStarts, UnsavedFailedStartError
from nightdokk.app.log_archive import LogArchive
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.session_states import SessionStates
from nightdokk.app.session_turns import AN_END, ANYTHING, NOTHING, Cancel, Turn
from nightdokk.app.stops import Stopped, can_cancel
from nightdokk.core.models import Session
from nightdokk.core.ports import ContainerInfo, ContainerSpec, NodeUnavailableError
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

type Still = Callable[[Session], bool]


class SessionExecutor:
    def __init__(self, repositories: SessionRepositories, host: SessionHost) -> None:
        self._sessions = repositories.sessions
        self._execution = host.execution
        self._clock = host.clock
        self._turns = host.turns
        self.containers = SessionContainers(repositories, host.execution, host.clock)
        self.states = SessionStates(repositories, host.clock)
        self.logs = LogArchive(host)
        self.failed_starts = FailedStarts(self._save_failed_start_if_free)

    def is_cancelled(self, session_id: UUID) -> bool:
        return self._turns.is_cancelled(session_id)

    def is_ending(self, session_id: UUID) -> bool:
        return self._turns.is_ending(session_id)

    def launch(self, session: Session, spec: ContainerSpec) -> Session:
        with self._turns.turn(session.id, Turn.CHANGE, NOTHING):
            current = self._sessions.get_session(session.id)
            if current.state != session.state:
                return current
            if session.state != SessionState.PROVISIONING:
                self.containers.stop_all(session.id)
            new = self._execution.start_container(spec)
            clean = session.recovery.validated_copy(failed_resumes=0, problem=None)
            started = session.validated_copy(container_id=new, recovery=clean, stream_line_offset=0)
            try:
                return self.states.move(started, SessionState.RUNNING)
            except Exception:
                self.containers.stop(session.id, new)
                raise

    def fail_start(self, session_id: UUID, error: str) -> Session:
        try:
            while True:
                with self._turns.turn(session_id, Turn.END, ANYTHING):
                    settled = self.save_failed_start(session_id, error)
                if settled is not None:
                    return settled
        except Exception as exc:
            self.failed_starts.note_unsaved(session_id, error)
            raise UnsavedFailedStartError(error) from exc

    def _save_failed_start_if_free(self, session_id: UUID, error: str) -> Session | None:
        with self._turns.turn_if_free(session_id) as free:
            return self.save_failed_start(session_id, error) if free else None

    def save_failed_start(self, session_id: UUID, error: str) -> Session | None:
        with self._sessions.stream_transaction():
            current = self._sessions.get_session(session_id)
            if current.state != SessionState.PROVISIONING:
                return current
            if self.is_cancelled(session_id):
                return None
            return self.states.move(current, SessionState.FAILED, error=error)

    def cancel(self, session_id: UUID) -> Session:
        can_cancel(self._sessions.get_session(session_id))
        cancel = Cancel(session_id)
        self._turns.ask(cancel)
        try:
            with self._turns.turn_of(cancel):
                session = self._sessions.get_session(session_id)
                if session.state == SessionState.CANCELLED:
                    return session
                can_cancel(session)
                return self._stop_and_save(session_id, SessionState.CANCELLED, None)
        finally:
            self._turns.withdraw(cancel)

    def end(self, session_id: UUID, error: str | Stopped, still: Still) -> Session:
        with self._turns.turn_unless_cancelled(session_id, AN_END) as free:
            with self._sessions.stream_transaction():
                session = self._sessions.get_session(session_id)
                if not free or not still(session):
                    return session
                self._turns.begin_stop(session_id)
            return self._stop_and_save(session_id, SessionState.FAILED, error)

    def _stop_and_save(
        self, session_id: UUID, state: SessionState, error: str | Stopped | None
    ) -> Session:
        self.containers.stop_all(session_id)
        with self._sessions.stream_transaction():
            if self.is_cancelled(session_id):
                state, error = SessionState.CANCELLED, None
            ended = self.states.move(self._sessions.get_session(session_id), state, error=error)
        self.logs.archive(session_id)
        return ended

    def report(
        self,
        session_id: UUID,
        still: Still,
        clean_up: Callable[[], object],
        save: Callable[[Session], Session],
    ) -> Session:
        with self._turns.turn_unless_cancelled(session_id, ANYTHING) as free:
            session = self._sessions.get_session(session_id)
            if not free or not still(session):
                return session
            clean_up()
            with self._sessions.stream_transaction():
                session = self._sessions.get_session(session_id)
                if self.is_cancelled(session_id) or not still(session):
                    return session
                session = save(session)
            if session.state in TERMINAL_STATES:
                self.logs.archive(session_id)
            return session

    def hold_for_problem(self, session_id: UUID, expected: SessionState, error: Exception) -> None:
        down = isinstance(error, NodeUnavailableError) or not self._execution.is_available()
        if not down and expected == SessionState.RUNNING:
            return
        with self._turns.turn_if_free(session_id) as free:
            if free:
                self._hold(session_id, expected, str(error), available=not down)

    def _hold(
        self, session_id: UUID, expected: SessionState, error: str, *, available: bool
    ) -> None:
        with self._sessions.stream_transaction():
            session = self._sessions.get_session(session_id)
            if session.state != expected:
                return
            outcome = recovery.hold_for_problem(session, error, self._clock.now(), available)
            fails = isinstance(outcome, recovery.Fail)
            if fails and self.is_cancelled(session_id):
                return
            self.states.hold(session, outcome)
        if fails:
            self.logs.archive(session_id)

    def change_containers(self, session_id: UUID, change: Callable[[Session], None]) -> None:
        with self._turns.turn_if_free(session_id) as free:
            if free:
                change(self._sessions.get_session(session_id))

    def stop_containers(self, session_id: UUID) -> None:
        with self._turns.turn(session_id, Turn.END, AN_END):
            self.containers.stop_all(session_id)

    def reattach(self, session: Session, container: ContainerInfo) -> None:
        with self._turns.turn(session.id, Turn.END, ANYTHING), self._sessions.stream_transaction():
            current = self._sessions.get_session(session.id)
            if current.state != session.state:
                return
            if current.container_id != container.id:
                current = current.validated_copy(container_id=container.id, stream_line_offset=0)
                self._sessions.update_session(current)
            if current.state == SessionState.PROVISIONING:
                self.states.move(current, SessionState.RUNNING)

    def fail_missing_container(self, session: Session) -> Session:
        with self._turns.turn(session.id, Turn.END, ANYTHING):
            with self._sessions.stream_transaction():
                current = self._sessions.get_session(session.id)
                if current.state != session.state or self.is_cancelled(session.id):
                    return current
                error = "Managed container is missing"
                current = self.states.move(current, SessionState.FAILED, error=error)
            self.logs.archive(session.id)
            return current
