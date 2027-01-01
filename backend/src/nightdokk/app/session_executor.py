import logging
from collections.abc import Callable, Generator, Iterable
from contextlib import contextmanager
from dataclasses import replace
from uuid import UUID

from nightdokk.app import recovery
from nightdokk.app.containers import SessionContainers
from nightdokk.app.failed_starts import FailedStarts, UnsavedFailedStartError
from nightdokk.app.log_archive import LogArchive
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.session_states import SessionStates
from nightdokk.app.session_turns import AN_END, ANYTHING, NOTHING, Turn
from nightdokk.app.stopping import SessionIsClosingError
from nightdokk.app.stops import Stopped, can_cancel
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.models import ResumeProblem, Session
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    NodeUnavailableError,
)
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)

NO_CONNECTION = ResumeProblem(
    kind="no_connection", error="The connection to the provider has not held for one minute"
)

type Still = Callable[[Session], bool]


class SessionExecutor:
    def __init__(self, repositories: SessionRepositories, host: SessionHost) -> None:
        self.sessions = repositories.sessions
        self._actions = repositories.actions
        self._execution = host.execution
        self._clock = host.clock
        self._connections = host.connections
        self._turns = host.turns
        self.containers = SessionContainers(repositories, host.execution, host.clock)
        self.states = SessionStates(repositories, host.clock)
        self.logs = LogArchive(host)
        self.failed_starts = FailedStarts(self._save_failed_start_if_free)

    def launch(
        self, session: Session, spec: ContainerSpec, save_with: Callable[[], None] = lambda: None
    ) -> Session:
        with self._turns.turn(session.id, Turn.CHANGE, NOTHING) as free:
            current = self.sessions.get_session(session.id)
            refuses = current.is_closing or current.archived_at is not None
            if not free or refuses or current.state != session.state:
                return current
            if session.state != SessionState.PROVISIONING:
                self.containers.stop_all(session.id)
            current = self.sessions.get_session(session.id)
            if current.is_closing:
                return current
            try:
                new = self._execution.start_container(self._guarded(session, spec))
            except StartRefusedError as refused:
                self._name_problem(session, refused.problem or NO_CONNECTION)
                return self.sessions.get_session(session.id)
            clean = session.recovery.validated_copy(failed_resumes=0, problem=None)
            started = session.validated_copy(container_id=new, recovery=clean, stream_line_offset=0)
            try:
                return self._save_launch(started, save_with)
            except Exception:
                self.containers.stop(session.id, new)
                raise

    def _guarded(self, session: Session, spec: ContainerSpec) -> ContainerSpec:
        def may_start() -> bool:
            if not spec.may_start():
                return False
            current = self.sessions.get_session(session.id)
            refuses = current.is_closing or current.archived_at is not None
            if refuses or current.state != session.state:
                return False
            self._connections.note_start(session.provider)
            return True

        return replace(spec, may_start=may_start)

    def _save_launch(self, started: Session, save_with: Callable[[], None]) -> Session:
        with self.sessions.stream_transaction():
            current = self.sessions.get_session(started.id)
            if current.is_closing:
                return current
            save_with()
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
            if current.is_closing or current.state != SessionState.PROVISIONING:
                return current
            return self.states.move(current, SessionState.FAILED, error=error)

    def waiting_sessions(self) -> list[UUID]:
        return self._actions.waiting_sessions()

    def accept_cancel(self, session_id: UUID) -> tuple[Session, bool]:
        with self.sessions.stream_transaction():
            session = self.sessions.get_session(session_id)
            if session.is_closing:
                return session, False
            can_cancel(session)
            self._actions.save_closing(session_id, "cancel", self._clock.now())
            self.sessions.update_session(session.validated_copy(question_id=None))
        return self._wake_for_closing(session_id), True

    def accept_archive(self, session_id: UUID) -> tuple[Session, bool]:
        with self.sessions.stream_transaction():
            session = self.sessions.get_session(session_id)
            if not self._save_archive(session):
                return session, False
        return self._wake_for_closing(session_id), True

    def accept_archives(self, steps: Iterable[UUID], end_run: Callable[[], None]) -> list[UUID]:
        with self.sessions.stream_transaction():
            end_run()
            archived = [
                step for step in steps if self._save_archive(self.sessions.get_session(step))
            ]
        for session_id in archived:
            self._wake_for_closing(session_id)
        return archived

    def _save_archive(self, session: Session) -> bool:
        if session.archiving or session.archived_at is not None:
            return False
        self._actions.save_closing(session.id, "archive", self._clock.now())
        self.sessions.update_session(session.validated_copy(question_id=None))
        return True

    def _wake_for_closing(self, session_id: UUID) -> Session:
        self._turns.ask_to_cancel(session_id)
        accepted = self.sessions.get_session(session_id)
        if not accepted.is_closing:
            self._turns.cancel_is_over(session_id)
        return accepted

    def carry_out(self, session_id: UUID) -> Session:
        with self._turns.turn_of_a_cancel(session_id):
            if not self.sessions.get_session(session_id).is_closing:
                return self._carry_out_ending(session_id)
            self.containers.stop_all(session_id)
            with self.sessions.stream_transaction():
                closed = self.states.close(self.sessions.get_session(session_id))
            self._turns.cancel_is_over(session_id)
            if closed.archived_at is not None:
                self.logs.compress(session_id)
            return closed

    def _carry_out_ending(self, session_id: UUID) -> Session:
        session = self.sessions.get_session(session_id)
        if not session.ending:
            return session
        self.containers.stop_all(session_id, ended=session.container_id)
        with self.sessions.stream_transaction():
            session = self.sessions.get_session(session_id)
            if not session.ending:
                return session
            return self.states.carry_out_ending(session)

    def _try_to_carry_out_ending(self, session_id: UUID) -> Session:
        try:
            return self._carry_out_ending(session_id)
        except Exception:
            _logger.exception("The end of session %s is tried again", session_id)
            return self.sessions.get_session(session_id)

    def _save_ending(
        self, session_id: UUID, still: Still, save: Callable[[Session], Session]
    ) -> bool:
        with self.sessions.stream_transaction():
            session = self.sessions.get_session(session_id)
            accepted = session.archived_at is None and not session.is_finishing and still(session)
            if accepted:
                save(session)
        return accepted

    def end(self, session_id: UUID, error: str | Stopped, still: Still) -> Session:
        return self._stop(
            session_id, still, lambda session: self.states.save_failure(session, error)
        )

    def wait_for_connection(self, session_id: UUID, error: str, still: Still) -> Session:
        def hold(session: Session) -> Session:
            outcome = recovery.hold_for_connection(session, error, self._clock.now())
            return self.states.hold(session, outcome)

        return self._stop(session_id, still, hold)

    def _stop(self, session_id: UUID, still: Still, save: Callable[[Session], Session]) -> Session:
        with self._turns.turn_of_a_stop(session_id) as free:
            if free and self._save_ending(session_id, still, save):
                return self._try_to_carry_out_ending(session_id)
        return self.sessions.get_session(session_id)

    def report(self, session_id: UUID, still: Still, save: Callable[[Session], Session]) -> Session:
        with self._turns.turn_of_a_report(session_id) as free:
            if free and self._save_ending(session_id, still, save):
                return self._try_to_carry_out_ending(session_id)
        return self.sessions.get_session(session_id)

    def hold_for_problem(self, expected: Session, error: Exception) -> None:
        down = isinstance(error, NodeUnavailableError) or not self._execution.is_available()
        if not down and expected.state == SessionState.RUNNING:
            return

        def still(session: Session) -> bool:
            same = session.container_id == expected.container_id
            return same and session.state == expected.state

        def hold(session: Session) -> Session:
            now = self._clock.now()
            outcome = recovery.hold_for_problem(session, str(error), now, not down)
            return self.states.hold(session, outcome)

        with self._turns.turn_if_free(expected.id) as free:
            if free:
                self._save_ending(expected.id, still, hold)

    def _name_problem(self, expected: Session, found: ResumeProblem) -> None:
        def still(session: Session) -> bool:
            problem = session.recovery.problem
            named = problem is not None and problem.kind == found.kind
            same = session.container_id == expected.container_id
            return same and session.state == expected.state and not named

        def note(session: Session) -> Session:
            session = recovery.with_problem(session, found)
            self.sessions.update_session(session)
            return session

        self._save_ending(expected.id, still, note)

    def note_problem(self, expected: Session, found: ResumeProblem) -> None:
        with self._turns.turn_if_free(expected.id) as free:
            if free:
                self._name_problem(expected, found)

    def change_pause(self, expected: Session, hold: recovery.Hold) -> None:
        def still(session: Session) -> bool:
            same = session.paused_limit == expected.paused_limit
            return same and session.recovery == expected.recovery

        with self._turns.turn_if_free(expected.id) as free:
            if free:
                self._save_ending(
                    expected.id, still, lambda session: self.states.hold(session, hold)
                )

    def change_containers(self, session_id: UUID, change: Callable[[Session], None]) -> None:
        with self._turns.turn_if_free(session_id) as free:
            session = self.sessions.get_session(session_id)
            if free and not session.is_closing:
                change(session)

    def stop_containers(self, session_id: UUID) -> None:
        with self._turns.turn(session_id, Turn.END, AN_END) as free:
            if not free:
                raise SessionIsClosingError
            self.containers.stop_all(session_id)

    @contextmanager
    def _saving_alone(self, session_id: UUID) -> Generator[Session]:
        with self._turns.turn(session_id, Turn.END, ANYTHING), self.sessions.stream_transaction():
            yield self.sessions.get_session(session_id)

    def reattach(self, session: Session, container: ContainerInfo) -> None:
        with self._saving_alone(session.id) as current:
            if current.is_closing or current.state != session.state:
                return
            if current.container_id != container.id:
                current = current.validated_copy(container_id=container.id, stream_line_offset=0)
                self.sessions.update_session(current)
            if current.state == SessionState.PROVISIONING:
                self.states.move(current, SessionState.RUNNING)

    def fail_missing_container(self, session: Session) -> Session:
        with self._saving_alone(session.id) as current:
            if current.is_finishing or current.state != session.state:
                return current
            error = "Managed container is missing"
            return self.states.move(current, SessionState.FAILED, error=error)
