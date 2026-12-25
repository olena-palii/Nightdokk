import logging
from collections.abc import Generator
from contextlib import contextmanager
from contextvars import ContextVar
from uuid import UUID

from nightdokk.app.node_watch import require_node
from nightdokk.core.models import NetworkBlockedPayload, Session
from nightdokk.core.ports import (
    ExecutionNodePort,
    NodeTimeoutError,
    NodeUnavailableError,
    SessionRepositoryPort,
)
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

_logger = logging.getLogger(__name__)
_released_here: ContextVar[UUID | None] = ContextVar("released_here", default=None)
_READING = (SessionState.PROVISIONING, SessionState.RUNNING)


class ContainerCleanup:
    def __init__(self, sessions: SessionRepositoryPort, execution: ExecutionNodePort) -> None:
        self._sessions = sessions
        self._execution = execution

    def remove_finished(self) -> None:
        reading = {
            session.id
            for state in _READING
            for session in self._sessions.list_sessions(state=state)
        }
        finished = [
            container
            for container in self._execution.list_managed_containers()
            if not container.running and container.session_id not in reading
        ]
        for container in finished:
            self._execution.remove_container(container.id)


def stop_or_try_again(execution: ExecutionNodePort, container_id: str | None) -> None:
    if container_id is None:
        return
    try:
        execution.stop_container(container_id)
    except (RuntimeError, OSError):
        _logger.exception("Container %s did not stop, trying once more", container_id)
        require_node(execution)
        _stop_or_report_node(execution, container_id)


def _stop_or_report_node(execution: ExecutionNodePort, container_id: str) -> None:
    try:
        execution.stop_container(container_id)
    except (RuntimeError, OSError) as exc:
        if not isinstance(exc, NodeTimeoutError) and execution.is_available():
            raise
        raise NodeUnavailableError from exc


def released_network(
    execution: ExecutionNodePort, session: Session
) -> NetworkBlockedPayload | None:
    if session.container_id is None:
        return None
    try:
        return execution.release_network(session.container_id)
    except (RuntimeError, OSError):
        _logger.exception("The refused hosts of session %s could not be read", session.id)
        return None


def stop_unwanted(
    execution: ExecutionNodePort, session: Session, container_id: str
) -> NetworkBlockedPayload | None:
    try:
        stop_or_try_again(execution, container_id)
    except (RuntimeError, OSError):
        _logger.exception("Container %s is still running", container_id)
    return released_network(execution, session.validated_copy(container_id=container_id))


class NetworkReleases:
    def __init__(self, execution: ExecutionNodePort) -> None:
        self._execution = execution
        self._captured: dict[UUID, NetworkBlockedPayload] = {}

    @contextmanager
    def released(self, session: Session) -> Generator[None]:
        if session.state != SessionState.RUNNING:
            yield
            return
        blocked = released_network(self._execution, session)
        if blocked is not None:
            self._captured[session.id] = blocked
        token = _released_here.set(session.id)
        try:
            yield
        finally:
            _released_here.reset(token)

    def forget(self, session: Session) -> None:
        if session.state in TERMINAL_STATES:
            self._captured.pop(session.id, None)

    def release(self, session: Session) -> NetworkBlockedPayload | None:
        if session.state != SessionState.RUNNING:
            return None
        captured = self._captured.pop(session.id, None)
        if captured is not None or _released_here.get() == session.id:
            return captured
        return released_network(self._execution, session)
