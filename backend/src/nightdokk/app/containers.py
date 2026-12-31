import logging
from collections.abc import Callable
from uuid import UUID

from nightdokk.app.node_watch import require_node
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.stream_files import LogReader, OutputLine
from nightdokk.core.models import Session
from nightdokk.core.ports import (
    ClockPort,
    ContainerInfo,
    ContainerNotStoppedError,
    ExecutionNodePort,
    NodeTimeoutError,
    NodeUnavailableError,
    RateLimitEvent,
    RetryEvent,
    WaitingInputEvent,
)
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
_STILL_RUNNING = (WaitingInputEvent, RateLimitEvent, RetryEvent)


def _asked_twice[Answer](execution: ExecutionNodePort, ask: Callable[[], Answer]) -> Answer:
    try:
        return ask()
    except (RuntimeError, OSError):
        _logger.exception("Podman refused, trying once more")
        require_node(execution)
    try:
        return ask()
    except (RuntimeError, OSError) as exc:
        if not isinstance(exc, NodeTimeoutError) and execution.is_available():
            raise ContainerNotStoppedError(exc) from exc
        raise NodeUnavailableError from exc


class SessionContainers:
    def __init__(
        self, repositories: SessionRepositories, execution: ExecutionNodePort, clock: ClockPort
    ) -> None:
        self._sessions = repositories.sessions
        self._events = repositories.events
        self._execution = execution
        self._clock = clock

    def of_session(self, session_id: UUID) -> list[ContainerInfo]:
        return [
            container
            for container in self._execution.list_managed_containers()
            if container.session_id == session_id
        ]

    def stop_all(self, session_id: UUID) -> None:
        for container in _asked_twice(self._execution, lambda: self.of_session(session_id)):
            if not container.started:
                self._discard(container.id)
            elif container.running:
                self.stop(session_id, container.id)
            elif container.network_open:
                self.close_network(session_id, container.id)

    def stop(self, session_id: UUID, container_id: str) -> None:
        _asked_twice(self._execution, lambda: self._execution.stop_container(container_id))
        self.close_network(session_id, container_id)

    def _discard(self, container_id: str) -> None:
        _asked_twice(self._execution, lambda: self._execution.discard_container(container_id))

    def remove(self, container: ContainerInfo) -> None:
        self._execution.remove_container(container.id)

    def discard_unknown(self, container: ContainerInfo) -> None:
        self._execution.discard_container(container.id)

    def stop_unneeded(self, session: Session) -> None:
        needed = session.container_id if session.state == SessionState.RUNNING else None
        failures: list[Exception] = []
        for container in self.of_session(session.id):
            try:
                if container.id != needed:
                    self._stop_once(container)
            except Exception as exc:
                failures.append(exc)
        if failures:
            raise ExceptionGroup("Not every container stopped", failures)

    def _stop_once(self, container: ContainerInfo) -> None:
        if not container.started:
            self._execution.discard_container(container.id)
            return
        if container.running:
            self._execution.stop_container(container.id)
        if container.running or container.network_open:
            self._report_network(container.session_id, container.id)

    def clean_up_before_ending(self, reader: LogReader, line: OutputLine, *, full: bool) -> None:
        ending = line.ending()
        if full or isinstance(ending, _STILL_RUNNING):
            self.stop(reader.session_id, reader.container_id)
        elif ending is not None:
            self.close_network(reader.session_id, reader.container_id)

    def close_network(self, session_id: UUID, container_id: str) -> bool:
        try:
            self._report_network(session_id, container_id)
        except Exception:
            _logger.exception("The refused hosts of session %s are not reported", session_id)
            return False
        return True

    def _report_network(self, session_id: UUID, container_id: str) -> None:
        blocked = self._execution.release_network(container_id)
        if blocked is None:
            return
        with self._sessions.stream_transaction():
            if self._events.claim_network_report(session_id, container_id):
                self._events.append_event(
                    session_id, blocked.kind, blocked.model_dump_json(), self._clock.now()
                )
