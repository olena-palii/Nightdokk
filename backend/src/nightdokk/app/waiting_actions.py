import logging
from functools import partial
from threading import Lock
from uuid import UUID

from nightdokk.app.session_executor import SessionExecutor
from nightdokk.app.session_host import Spawn
from nightdokk.app.stopping import StartGate, StoppingError

_logger = logging.getLogger(__name__)


class WaitingActions:
    def __init__(self, executor: SessionExecutor, starts: StartGate, spawn: Spawn) -> None:
        self._executor = executor
        self._starts = starts
        self._spawn = spawn
        self._claim = Lock()
        self._under_way: set[UUID] = set()
        self._reported: set[UUID] = set()

    def carry_out_soon(self, session_id: UUID) -> None:
        with self._claim:
            if session_id in self._under_way:
                return
            self._under_way.add(session_id)
        try:
            self._spawn(partial(self._run, session_id))
        except Exception:
            self._under_way.discard(session_id)
            _logger.exception("The action of session %s waits for its next try", session_id)

    def carry_out_waiting(self) -> None:
        for session_id in self._executor.waiting_sessions():
            self.carry_out_soon(session_id)

    def _run(self, session_id: UUID) -> None:
        try:
            with self._starts.starting():
                self._executor.carry_out(session_id)
        except StoppingError:
            _logger.info("The action of session %s waits for the next start", session_id)
        except Exception:
            if session_id not in self._reported:
                _logger.exception("The action of session %s is tried again", session_id)
            self._reported.add(session_id)
        else:
            self._reported.discard(session_id)
        finally:
            self._under_way.discard(session_id)
