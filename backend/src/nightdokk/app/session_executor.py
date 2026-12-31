from collections.abc import Callable
from uuid import UUID

from nightdokk.app import recovery
from nightdokk.app.containers import SessionContainers
from nightdokk.app.failed_starts import FailedStarts, UnsavedFailedStartError
from nightdokk.app.log_archive import LogArchive
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.session_states import SessionStates
from nightdokk.app.session_turns import AN_END, ANYTHING, NOTHING, Turn
from nightdokk.app.stops import Stopped, can_cancel
from nightdokk.core.models import Session
from nightdokk.core.ports import ContainerInfo, ContainerSpec, NodeUnavailableError
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

type Still = Callable[[Session], bool]


class SessionExecutor:
    def __init__(self, repositories: SessionRepositories, host: SessionHost) -> None:
        self.sessions = repositories.sessions
        self._actions = repositories.actions
        self._execution = host.execution
        self._clock = host.clock
        self._turns = host.turns
        self.containers = SessionContainers(repositories, host.execution, host.clock)
        self.states = SessionStates(repositories, host.clock)
        self.logs = LogArchive(host)
        self.failed_starts = FailedStarts(self._save_failed_start_if_free)

    def is_ending(self, session: Session) -> bool:
        return session.cancelling or self._turns.is_stopping(session.id)

    def launch(self, session: Session, spec: ContainerSpec) -> Session:
        with self._turns.turn(session.id, Turn.CHANGE, NOTHING) as free:
            current = self.sessions.get_session(session.id)
            if not free or current.cancelling or current.state != session.state:
                return current
            if session.state != SessionState.PROVISIONING:
                self.containers.stop_all(session.id)
            current = self.sessions.get_session(session.id)
            if current.cancelling:
                return current
            new = self._execution.start_container(spec)
            clean = session.recovery.validated_copy(failed_resumes=0, problem=None)
            started = session.validated_copy(container_id=new, recovery=clean, stream_line_offset=0)
            try:
                return self._save_launch(started)
            except Exception:
                self.containers.stop(session.id, new)
                raise

    def _save_launch(self, started: Session) -> Session:
        with self.sessions.stream_transaction():
            current = self.sessions.get_session(started.id)
            if current.cancelling:
                return current
            return self.states.move(started, SessionState.RUNNING)

    def fail_start(self, session_id: UUID, error: str) -> Session:
        try:
            with self._turns.turn(session_id, Turn.END, ANYTHING):
                return self.save_failed_start(session_id, error)
        except Exception as exc:
            self.failed_starts.note_unsaved(session_id, error)
            raise UnsavedFailedStartError(error) from exc

    def _save_failed_start_if_free(self, session_id: UUID, error: str) -> Session | None:
        with self._turns.turn_if_free(session_id) as free:
            return self.save_failed_start(session_id, error) if free else None

    def save_failed_start(self, session_id: UUID, error: str) -> Session:
        with self.sessions.stream_transaction():
            current = self.sessions.get_session(session_id)
            if current.cancelling or current.state != SessionState.PROVISIONING:
                return current
            return self.states.move(current, SessionState.FAILED, error=error)

    def waiting_cancels(self) -> list[UUID]:
        return self._actions.waiting_cancels()

    def accept_cancel(self, session_id: UUID) -> tuple[Session, bool]:
        with self.sessions.stream_transaction():
            session = self.sessions.get_session(session_id)
            if session.cancelling:
                return session, False
            can_cancel(session)
            self._actions.save_cancel(session_id, self._clock.now())
            self.sessions.update_session(session.validated_copy(question_id=None))
        self._turns.ask_to_cancel(session_id)
        accepted = self.sessions.get_session(session_id)
        if not accepted.cancelling:
            self._turns.cancel_is_over(session_id)
        return accepted, True

    def carry_out_cancel(self, session_id: UUID) -> Session:
        with self._turns.turn_of_a_cancel(session_id):
            if not self.sessions.get_session(session_id).cancelling:
                return self.sessions.get_session(session_id)
            self.containers.stop_all(session_id)
            with self.sessions.stream_transaction():
                self.states.move(self.sessions.get_session(session_id), SessionState.CANCELLED)
                self._actions.carried_out(session_id, self._clock.now())
            self._turns.cancel_is_over(session_id)
            self.logs.archive(session_id)
            return self.sessions.get_session(session_id)

    def end(self, session_id: UUID, error: str | Stopped, still: Still) -> Session:
        with self._turns.turn_of_a_stop(session_id) as free:
            with self.sessions.stream_transaction():
                session = self.sessions.get_session(session_id)
                if not free or session.cancelling or not still(session):
                    return session
                self._turns.begin_stop(session_id)
            self.containers.stop_all(session_id)
            with self.sessions.stream_transaction():
                session = self.sessions.get_session(session_id)
                if session.cancelling:
                    return session
                ended = self.states.move(session, SessionState.FAILED, error=error)
            self.logs.archive(session_id)
            return ended

    def report(
        self,
        session_id: UUID,
        still: Still,
        clean_up: Callable[[], object],
        save: Callable[[Session], Session],
    ) -> Session:
        with self._turns.turn_of_a_report(session_id) as free:
            session = self.sessions.get_session(session_id)
            if not free or not still(session):
                return session
            clean_up()
            with self.sessions.stream_transaction():
                session = self.sessions.get_session(session_id)
                if session.cancelling or not still(session):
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
        with self.sessions.stream_transaction():
            session = self.sessions.get_session(session_id)
            if session.cancelling or session.state != expected:
                return
            outcome = recovery.hold_for_problem(session, error, self._clock.now(), available)
            fails = isinstance(outcome, recovery.Fail)
            self.states.hold(session, outcome)
        if fails:
            self.logs.archive(session_id)

    def change_containers(self, session_id: UUID, change: Callable[[Session], None]) -> None:
        with self._turns.turn_if_free(session_id) as free:
            session = self.sessions.get_session(session_id)
            if free and not session.cancelling:
                change(session)

    def stop_containers(self, session_id: UUID) -> None:
        with self._turns.turn(session_id, Turn.END, AN_END) as free:
            if not free:
                raise NodeUnavailableError
            self.containers.stop_all(session_id)

    def reattach(self, session: Session, container: ContainerInfo) -> None:
        with self._turns.turn(session.id, Turn.END, ANYTHING), self.sessions.stream_transaction():
            current = self.sessions.get_session(session.id)
            if current.cancelling or current.state != session.state:
                return
            if current.container_id != container.id:
                current = current.validated_copy(container_id=container.id, stream_line_offset=0)
                self.sessions.update_session(current)
            if current.state == SessionState.PROVISIONING:
                self.states.move(current, SessionState.RUNNING)

    def fail_missing_container(self, session: Session) -> Session:
        with self._turns.turn(session.id, Turn.END, ANYTHING):
            with self.sessions.stream_transaction():
                current = self.sessions.get_session(session.id)
                if current.cancelling or current.state != session.state:
                    return current
                error = "Managed container is missing"
                current = self.states.move(current, SessionState.FAILED, error=error)
            self.logs.archive(session.id)
            return current
