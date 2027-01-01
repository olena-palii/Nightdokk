from collections.abc import Callable
from uuid import UUID

from nightdokk.core.ports import (
    ClockPort,
    ExecutionNodePort,
    NodeRepositoryPort,
    NodeUnavailableError,
)


class Heartbeat:
    def __init__(
        self,
        nodes: NodeRepositoryPort,
        node_id: UUID,
        podman: ExecutionNodePort,
        clock: ClockPort,
    ) -> None:
        self._nodes = nodes
        self._node_id = node_id
        self._podman = podman
        self._clock = clock

    def __call__(self, usable: bool) -> None:
        answers = usable or self._podman.is_available()
        self._nodes.save_heartbeat(self._node_id, answers, self._clock.now())


class NodeWatch:
    def __init__(
        self, execution: ExecutionNodePort, save: Callable[[bool], None] | None = None
    ) -> None:
        self._execution = execution
        self._save = save
        self.down = False

    def check(self) -> None:
        self.down = not self._execution.is_available()

    def save_heartbeat(self) -> None:
        if self._save is not None:
            self._save(not self.down)


def require_node(execution: ExecutionNodePort) -> None:
    if not execution.is_available():
        raise NodeUnavailableError
