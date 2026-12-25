import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from functools import partial
from uuid import UUID

from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.core.ports import ContainerInfo
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
_READING = (SessionState.PROVISIONING, SessionState.RUNNING)
_TRY_AGAIN = tuple(timedelta(seconds=seconds) for seconds in (10, 30, 60, 300))


class ContainerCleanup:
    def __init__(self, sessions: SessionService) -> None:
        self._sessions = sessions
        self._execution = sessions.host.execution
        self._clock = sessions.host.clock
        self._failures: dict[UUID, tuple[int, datetime]] = {}
        self._left_over: set[str] = set()

    def stop_left_over(self) -> None:
        self._left_over = {found.id for found in self._execution.list_managed_containers()}
        self.stop_unneeded()

    def stop_unneeded(self) -> None:
        live = [
            container
            for container in self._execution.list_managed_containers()
            if container.running or container.network_open
        ]
        owners = {container.session_id for container in live}
        self._failures = {key: value for key, value in self._failures.items() if key in owners}
        known = {session_id for session_id in owners if self._knows(session_id)}
        for session_id in known:
            self._try(session_id, partial(self._sessions.stop_unneeded_containers, session_id))
        for container in live:
            if container.id in self._left_over and container.session_id not in known:
                stop = partial(self._execution.stop_container, container.id)
                self._try(container.session_id, stop)

    def _knows(self, session_id: UUID) -> bool:
        try:
            self._sessions.get_session(session_id)
        except LookupError:
            return False
        return True

    def _try(self, session_id: UUID, stop: Callable[[], None]) -> None:
        failures, not_before = self._failures.get(session_id, (0, self._clock.now()))
        if self._clock.now() < not_before:
            return
        try:
            stop()
        except StoppingError:
            raise
        except Exception:
            wait = _TRY_AGAIN[min(failures, len(_TRY_AGAIN) - 1)]
            self._failures[session_id] = (failures + 1, self._clock.now() + wait)
            _logger.exception("Session %s keeps a container, next try in %s", session_id, wait)
        else:
            self._failures.pop(session_id, None)

    def remove_finished(self) -> None:
        reading = {
            session.id
            for state in _READING
            for session in self._sessions.list_sessions(state=state)
        }
        for container in self._execution.list_managed_containers():
            if not container.running and container.session_id not in reading:
                self._remove(container)

    def _remove(self, container: ContainerInfo) -> None:
        if self._knows(container.session_id):
            self._sessions.containers.close_network(container.session_id, container.id)
        self._execution.remove_container(container.id)
