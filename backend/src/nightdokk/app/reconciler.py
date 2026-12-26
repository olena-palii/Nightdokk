from uuid import UUID

from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.sessions import SessionService
from nightdokk.core.ports import ExecutionNodePort
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState


class StartupReconciler:
    def __init__(self, sessions: SessionService, execution: ExecutionNodePort) -> None:
        self._sessions = sessions
        self._execution = execution
        self.cleanup = ContainerCleanup(sessions)

    def reconcile(self) -> None:
        ended = self._ended_with_log()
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
        containers = self._execution.list_managed_containers()
        ended -= {container.session_id for container in containers if container.running}
        logs = self._sessions.logs
        if uncompressed := [ended_id for ended_id in ended if not logs.has_archive(ended_id)]:
            logs.archive_in_background(uncompressed)

    def _ended_with_log(self) -> set[UUID]:
        folders = self._sessions.logs.folders_with_log()
        return {ended for name in folders if (ended := self._ended_session(name))}

    def _ended_session(self, folder: str) -> UUID | None:
        try:
            session = self._sessions.get_session(UUID(folder))
        except (LookupError, ValueError):
            return None
        return session.id if session.state in TERMINAL_STATES else None
