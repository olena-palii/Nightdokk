import logging
from collections.abc import Callable
from datetime import timedelta
from threading import Thread
from time import sleep
from uuid import UUID

from nightdokk.app.sessions import SessionService
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
READ_AGAIN_SECONDS = (1, 5, 15, 30, 60)
_READ_WELL = timedelta(minutes=1)


class _CancelPendingError(RuntimeError):
    pass


class LogReaders:
    def __init__(self, sessions: SessionService, wait: Callable[[float], None] = sleep) -> None:
        self._sessions = sessions
        self._clock = sessions.host.clock
        self._wait = wait

    def attach(self, session_id: UUID) -> None:
        Thread(target=self.follow, args=(session_id,), daemon=True).start()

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
