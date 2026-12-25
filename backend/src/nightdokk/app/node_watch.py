from nightdokk.core.ports import ExecutionNodePort, NodeUnavailableError


class NodeWatch:
    def __init__(self, execution: ExecutionNodePort) -> None:
        self._execution = execution
        self.down = False

    def check(self) -> None:
        self.down = not self._execution.is_available()


def require_node(execution: ExecutionNodePort) -> None:
    if not execution.is_available():
        raise NodeUnavailableError
