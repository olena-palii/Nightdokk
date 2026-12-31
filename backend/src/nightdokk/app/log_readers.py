import logging
from collections.abc import Callable, Iterator
from datetime import datetime, timedelta
from functools import partial
from threading import Lock
from time import sleep
from typing import Protocol
from uuid import UUID

from nightdokk.app.session_host import SessionHost, Spawn
from nightdokk.core.models import Session
from nightdokk.core.ports import NodeUnavailableError
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
READ_AGAIN_SECONDS = (1, 5, 15, 30, 60)
_READ_WELL = timedelta(minutes=1)


class _StopPendingError(RuntimeError):
    pass


def _reads(session: Session, container_id: str) -> bool:
    reads = session.state == SessionState.RUNNING and session.container_id == container_id
    return reads and not session.cancelling


class ReadSessions(Protocol):
    host: SessionHost

    def get_session(self, session_id: UUID) -> Session: ...

    def list_sessions(self, *, state: SessionState) -> list[Session]: ...

    def consume_logs(self, session_id: UUID) -> Session: ...

    def hold_for_problem(
        self, session_id: UUID, expected: SessionState, error: Exception
    ) -> None: ...

    def fail_reading(self, session_id: UUID, error: str) -> None: ...


class LogReaders:
    def __init__(
        self, sessions: ReadSessions, spawn: Spawn, wait: Callable[[float], None] = sleep
    ) -> None:
        self._sessions = sessions
        self._spawn = spawn
        self._started: dict[str, datetime | None] = {}
        self._ended: set[str] = set()
        self._claim = Lock()
        self._clock = sessions.host.clock
        self._wait = wait

    def start(self, session_id: UUID, container_id: str) -> None:
        with self._claim:
            if self._started.get(container_id) is not None:
                return
            refused_before = container_id in self._started
            self._started[container_id] = self._clock.now()
        try:
            self._spawn(partial(self._run, session_id, container_id))
        except Exception:
            self._started[container_id] = None
            if not refused_before:
                _logger.exception("The log reader of session %s could not start", session_id)

    def _run(self, session_id: UUID, container_id: str) -> None:
        try:
            self.follow(session_id, container_id)
        except Exception:
            self._started[container_id] = None
            _logger.exception("The log reader of session %s ended unexpectedly", session_id)

    def note_ended(self, container_id: str) -> None:
        self._ended.add(container_id)

    def open_log(self, container_id: str) -> Iterator[str]:
        host = self._sessions.host
        if container_id in self._ended:
            return host.execution.read_ended_log(container_id, host.storage.max_stream_bytes)
        return host.execution.stream_logs(container_id)

    def _reads_on_after_an_outage(self, session: Session) -> bool:
        return session.container_id in self._ended or session.provider_session_id is None

    def keep_for_later(self, session: Session) -> None:
        if self._reads_on_after_an_outage(session):
            raise NodeUnavailableError

    def _node_is_down(self, error: Exception) -> bool:
        return (
            isinstance(error, NodeUnavailableError)
            or not self._sessions.host.execution.is_available()
        )

    def start_missing(self) -> None:
        noted = tuple(self._started)
        running = {
            session.container_id: session.id
            for session in self._sessions.list_sessions(state=SessionState.RUNNING)
            if not session.cancelling
        }
        for container_id in noted:
            if container_id not in running:
                self._started.pop(container_id, None)
        self._ended.intersection_update(running)
        missing = {
            container_id: session_id
            for container_id, session_id in running.items()
            if container_id is not None and self._started.get(container_id) is None
        }
        for container_id, session_id in missing.items():
            if not self._sessions.host.execution.is_available():
                return
            self.start(session_id, container_id)

    def quiet_from(self, session: Session, checked_from: datetime) -> datetime:
        started = self._started.get(session.container_id or "")
        return max(checked_from, started or self._clock.now())

    def follow(self, session_id: UUID, container_id: str) -> None:
        failures, reached = 0, 0
        while True:
            started = self._clock.now()
            error = self._read(session_id, container_id)
            if error is None:
                return
            if isinstance(error, _StopPendingError):
                self._wait(READ_AGAIN_SECONDS[0])
                continue
            offset = self._offset_to_continue(session_id, error, (container_id, reached))
            if offset is None:
                return
            if offset > reached or self._clock.now() - started >= _READ_WELL:
                failures = 0
            reached = offset
            if failures == len(READ_AGAIN_SECONDS) and self._gave_up(session_id, error):
                return
            failures = min(failures + 1, len(READ_AGAIN_SECONDS))
            self._wait(READ_AGAIN_SECONDS[failures - 1])

    def _read(self, session_id: UUID, container_id: str) -> Exception | None:
        try:
            if not _reads(self._sessions.get_session(session_id), container_id):
                return None
            if container_id in self._ended and not self._sessions.host.execution.is_available():
                return NodeUnavailableError()
            after = self._sessions.consume_logs(session_id)
        except Exception as exc:
            _logger.exception("Session log reader failed for %s", session_id)
            return exc
        return _StopPendingError() if _reads(after, container_id) else None

    def _offset_to_continue(
        self, session_id: UUID, error: Exception, place: tuple[str, int]
    ) -> int | None:
        container_id, reached = place
        try:
            session = self._sessions.get_session(session_id)
            if not _reads(session, container_id):
                return None
            if not self._reads_on_after_an_outage(session):
                self._sessions.hold_for_problem(session_id, SessionState.RUNNING, error)
            elif self._node_is_down(error):
                self._started[container_id] = None
                return None
            session = self._sessions.get_session(session_id)
        except Exception:
            _logger.exception("The failed log reader of %s could not be recorded", session_id)
            return reached
        return session.stream_line_offset if _reads(session, container_id) else None

    def _gave_up(self, session_id: UUID, error: Exception) -> bool:
        try:
            self._sessions.fail_reading(session_id, f"The session log cannot be read: {error}")
            return self._sessions.get_session(session_id).state != SessionState.RUNNING
        except Exception:
            _logger.exception("Session %s could not be stopped", session_id)
            return False
