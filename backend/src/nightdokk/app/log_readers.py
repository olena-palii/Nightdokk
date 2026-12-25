import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from functools import partial
from time import sleep
from typing import Protocol
from uuid import UUID

from nightdokk.app.session_host import SessionHost, Spawn
from nightdokk.core.models import Session
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
READ_AGAIN_SECONDS = (1, 5, 15, 30, 60)
_READ_WELL = timedelta(minutes=1)


class _CancelPendingError(RuntimeError):
    pass


class ReadSessions(Protocol):
    host: SessionHost

    def get_session(self, session_id: UUID) -> Session: ...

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
        self._late: dict[UUID, datetime | None] = {}
        self._clock = sessions.host.clock
        self._wait = wait

    def start(self, session_id: UUID) -> None:
        try:
            self._spawn(partial(self.follow, session_id))
        except RuntimeError:
            if session_id not in self._late:
                _logger.exception("The log reader of session %s could not start", session_id)
            self._late[session_id] = None
        else:
            if session_id in self._late:
                self._late[session_id] = self._clock.now()

    def start_late(self) -> None:
        for session_id, started in tuple(self._late.items()):
            if not self._runs(session_id):
                self._late.pop(session_id, None)
            elif started is None:
                self.start(session_id)

    def _runs(self, session_id: UUID) -> bool:
        try:
            return self._sessions.get_session(session_id).state == SessionState.RUNNING
        except LookupError:
            return False

    def quiet_from(self, session_id: UUID, checked_from: datetime) -> datetime:
        if session_id not in self._late:
            return checked_from
        return max(checked_from, self._late[session_id] or self._clock.now())

    def follow(self, session_id: UUID) -> None:
        failures, reached = 0, 0
        while True:
            started = self._clock.now()
            error = self._read(session_id)
            if error is None:
                return
            if isinstance(error, _CancelPendingError):
                self._wait(READ_AGAIN_SECONDS[0])
                continue
            offset = self._offset_to_continue(session_id, error, reached)
            if offset is None:
                return
            if offset > reached or self._clock.now() - started >= _READ_WELL:
                failures = 0
            reached = offset
            if failures == len(READ_AGAIN_SECONDS) and self._gave_up(session_id, error):
                return
            failures = min(failures + 1, len(READ_AGAIN_SECONDS))
            self._wait(READ_AGAIN_SECONDS[failures - 1])

    def _read(self, session_id: UUID) -> Exception | None:
        try:
            before = self._sessions.get_session(session_id)
            if before.state != SessionState.RUNNING:
                return None
            after = self._sessions.consume_logs(session_id)
        except Exception as exc:
            _logger.exception("Session log reader failed for %s", session_id)
            return exc
        if after.state != SessionState.RUNNING or after.container_id != before.container_id:
            return None
        return _CancelPendingError()

    def _offset_to_continue(self, session_id: UUID, error: Exception, reached: int) -> int | None:
        try:
            self._sessions.hold_for_problem(session_id, SessionState.RUNNING, error)
            session = self._sessions.get_session(session_id)
        except Exception:
            _logger.exception("The failed log reader of %s could not be recorded", session_id)
            return reached
        return session.stream_line_offset if session.state == SessionState.RUNNING else None

    def _gave_up(self, session_id: UUID, error: Exception) -> bool:
        try:
            self._sessions.fail_reading(session_id, f"The session log cannot be read: {error}")
            return self._sessions.get_session(session_id).state != SessionState.RUNNING
        except Exception:
            _logger.exception("Session %s could not be stopped", session_id)
            return False
