import logging

from nightdokk.app.node_watch import require_node
from nightdokk.core.models import NetworkBlockedPayload, Session
from nightdokk.core.ports import ExecutionNodePort, SessionRepositoryPort
from nightdokk.core.state_machine import SessionState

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
        execution.stop_container(container_id)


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
