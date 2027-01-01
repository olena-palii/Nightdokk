from collections.abc import Callable

from nightdokk.core.ports import ExecutionNodePort, NodeUnavailableError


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
