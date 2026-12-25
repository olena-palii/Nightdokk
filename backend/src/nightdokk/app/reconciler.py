from collections.abc import Callable
from uuid import UUID

from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.sessions import SessionService
from nightdokk.core.ports import ExecutionNodePort
from nightdokk.core.state_machine import SessionState


class StartupReconciler:
    def __init__(
        self,
        sessions: SessionService,
        execution: ExecutionNodePort,
        attach: Callable[[UUID], None],
    ) -> None:
        self._sessions = sessions
        self._execution = execution
        self._attach = attach
        self.cleanup = ContainerCleanup(sessions)

    def reconcile(self) -> None:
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
            self._sessions.reattach(session, container.id)
            if container.running:
                self._attach(session.id)
            else:
                self._sessions.consume_logs(session.id)
        for missing in active.values():
            self._sessions.fail_missing_container(missing)
        self.cleanup.stop_left_over()
