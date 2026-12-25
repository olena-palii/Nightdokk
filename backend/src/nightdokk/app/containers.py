import logging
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


def stop_or_try_again(execution: ExecutionNodePort, container_id: str) -> None:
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
        self._early: dict[UUID, NetworkBlockedPayload | None] = {}
        self._failed: set[UUID] = set()

    def release_early(self, session: Session) -> None:
        if session.state != SessionState.RUNNING or session.container_id is None:
            return
        try:
            blocked = self._execution.release_network(session.container_id)
        except (RuntimeError, OSError):
            _logger.exception("The refused hosts of session %s could not be read", session.id)
            if session.id not in self._early:
                self._early[session.id] = None
                self._failed.add(session.id)
            return
        self._early[session.id] = blocked or self._early.get(session.id)
        self._failed.discard(session.id)

    def forget(self, session: Session) -> None:
        if session.state in TERMINAL_STATES or session.id in self._failed:
            self._early.pop(session.id, None)
            self._failed.discard(session.id)

    def release(self, session: Session) -> NetworkBlockedPayload | None:
        if session.state != SessionState.RUNNING:
            return None
        self._failed.discard(session.id)
        try:
            return self._early.pop(session.id)
        except KeyError:
            return released_network(self._execution, session)
