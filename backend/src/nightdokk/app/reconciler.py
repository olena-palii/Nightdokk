from uuid import UUID

from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.node_watch import require_node
from nightdokk.app.sessions import SessionService
from nightdokk.core.ports import ExecutionNodePort
from nightdokk.core.state_machine import SessionState


class StartupReconciler:
    def __init__(self, sessions: SessionService, execution: ExecutionNodePort) -> None:
        self._sessions = sessions
        self._execution = execution
        self.cleanup = ContainerCleanup(sessions)

    def reconcile(self) -> None:
        archived = self._archived_with_log()
        active = {
            session.id: session
            for state in (SessionState.PROVISIONING, SessionState.RUNNING)
            for session in self._sessions.list_sessions(state=state)
        }
        containers = [found for found in self._execution.list_managed_containers() if found.started]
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
        self.cleanup.stop_unneeded()
        require_node(self._execution)
        if stopped := archived - self.cleanup.sessions_not_stopped():
            self._sessions.logs.compress_left_over(stopped)

    def _archived_with_log(self) -> set[UUID]:
        folders = self._sessions.logs.folders_with_log()
        return {found for name in folders if (found := self._archived_session(name))}

    def _archived_session(self, folder: str) -> UUID | None:
        try:
            session = self._sessions.get_session(UUID(folder))
        except (LookupError, ValueError):
            return None
        return session.id if session.archived_at is not None else None
