import logging
from collections.abc import Generator
from contextlib import contextmanager
from datetime import datetime, timedelta
from uuid import UUID

from nightdokk.app.node_watch import require_node
from nightdokk.app.session_executor import NO_CONNECTION
from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.app.stops import is_stalled
from nightdokk.core.models import ResumeProblem, Session, StopKind
from nightdokk.core.ports import ClockPort
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
_TICK_GAP = timedelta(minutes=1)
_SIGNED_OUT = ResumeProblem(kind="signed_out", error="The provider is signed out")


@contextmanager
def _one_session(session_id: UUID) -> Generator[None]:
    try:
        yield
    except StoppingError:
        raise
    except Exception:
        _logger.exception("The limit scheduler skipped session %s", session_id)


class LimitScheduler:
    def __init__(self, sessions: SessionService, clock: ClockPort) -> None:
        self._sessions = sessions
        self._execution = sessions.host.execution
        self._connections = sessions.host.connections
        self._clock = clock
        self._last_tick: datetime | None = None
        self._quiet_from = clock.now()

    def tick(self, *, node_down: bool = False) -> None:
        self._sessions.failed_starts.save_again()
        self._sessions.sign_ins.read_marks()
        if not node_down:
            self._sessions.readers.start_missing()
        now = self._clock.now()
        if self._last_tick is None or now - self._last_tick > _TICK_GAP:
            self._quiet_from = now
        self._last_tick = now
        waiting = self._sessions.list_resumable_sessions()
        running = self._sessions.list_sessions(state=SessionState.RUNNING)
        self._resume_due(now, waiting, node_down)
        self._stop_stalled(now, running)

    def restart_silence(self) -> None:
        self._quiet_from = self._clock.now()

    def _resume_due(self, now: datetime, waiting: list[Session], node_down: bool) -> None:
        for session in waiting:
            with _one_session(session.id):
                if self._sessions.wait_for_learned_reset(session):
                    continue
                paused = session.paused_limit
                if paused is not None and paused.resume_at <= now:
                    self._resume_with_connection(session, node_down)

    def _resume_with_connection(self, session: Session, node_down: bool) -> None:
        problem = session.recovery.problem
        if self._connections.holds(session.provider):
            if self._sessions.sign_ins.may_start(session.provider, session.id):
                self._resume(session)
            elif problem is None or problem.kind != "signed_out":
                self._sessions.note_problem(session, _SIGNED_OUT)
            return
        reasons = {"no_connection", "node_unavailable"} if node_down else {"no_connection"}
        known = problem is not None and problem.kind in reasons
        if not known:
            self._sessions.note_problem(session, NO_CONNECTION)

    def _stop_stalled(self, now: datetime, running: list[Session]) -> None:
        stalled: list[tuple[Session, datetime]] = []
        for session in running:
            quiet_from = self._sessions.readers.quiet_from(session, self._quiet_from)
            if is_stalled(session, now, quiet_from):
                stalled.append((session, quiet_from))
        if stalled and not self._execution.is_available():
            self._quiet_from = now
            return
        for silent, quiet_from in stalled:
            if not self._connections.check_now(silent.provider):
                continue

            def still(
                current: Session, silent: Session = silent, quiet_from: datetime = quiet_from
            ) -> bool:
                same = current.container_id == silent.container_id
                return same and is_stalled(current, now, quiet_from)

            with _one_session(silent.id):
                last_output = silent.last_activity_at or silent.updated_at
                if self._connections.broke_since(silent.provider, last_output):
                    self._sessions.wait_for_connection(silent.id, still)
                else:
                    self._sessions.stop(silent.id, StopKind.STALLED, still)

    def _resume(self, session: Session) -> None:
        try:
            require_node(self._execution)
            self._sessions.resume_limit(session.id)
        except StoppingError:
            raise
        except Exception as exc:
            _logger.exception("Session %s could not resume", session.id)
            self._sessions.hold_for_problem(session, exc)
