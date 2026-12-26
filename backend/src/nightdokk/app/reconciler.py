import logging
from uuid import UUID

from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.sessions import SessionService
from nightdokk.core.ports import ExecutionNodePort
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

_logger = logging.getLogger(__name__)


class StartupReconciler:
    def __init__(self, sessions: SessionService, execution: ExecutionNodePort) -> None:
        self._sessions = sessions
        self._execution = execution
        self.cleanup = ContainerCleanup(sessions)

    def reconcile(self) -> None:
        self._archive_left_logs()
        active = {
            session.id: session
            for state in (SessionState.PROVISIONING, SessionState.RUNNING)
            for session in self._sessions.list_sessions(state=state)
        }
        containers = self._execution.list_managed_containers()
        for container in containers:
            session = active.get(container.session_id)
            if (
                session is None
                or session.node_id != container.node_id
                or (session.container_id is not None and session.container_id != container.id)
            ):
                continue
            active.pop(container.session_id)
            self._sessions.reattach(session, container)
        for missing in active.values():
            self._sessions.fail_missing_container(missing)
        self.cleanup.stop_left_over()

    def _archive_left_logs(self) -> None:
        for directory in self._sessions.host.storage.artifacts.iterdir():
            try:
                if not (directory / "stream.jsonl").exists():
                    continue
                session = self._sessions.get_session(UUID(directory.name))
                if session.state in TERMINAL_STATES:
                    self._sessions.archive_log(session.id)
            except (OSError, LookupError, ValueError):
                _logger.exception("The log in %s was not checked", directory)
