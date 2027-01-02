from collections.abc import Callable, Iterator
from pathlib import Path
from threading import local

from nightdokk.app.node_watch import require_node
from nightdokk.core.models import NetworkBlockedPayload
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    ExecutionNodePort,
    NodeUnavailableError,
)


class _Pass(local):
    held = False


class NodeGate:
    def __init__(self, node: ExecutionNodePort) -> None:
        self._node = node
        self._recovered = False
        self._pass = _Pass()

    @property
    def _is_open(self) -> bool:
        return self._recovered or self._pass.held

    def require_recovered(self) -> None:
        if not self._is_open:
            raise NodeUnavailableError

    @property
    def _reached(self) -> ExecutionNodePort:
        self.require_recovered()
        return self._node

    def recover(self, work: Callable[[], None]) -> None:
        if self._recovered:
            return
        self._pass.held = True
        try:
            require_node(self._node)
            work()
            self._recovered = True
        finally:
            self._pass.held = False

    def is_available(self) -> bool:
        return self._is_open and self._node.is_available()

    def has_image(self, image: str) -> bool | None:
        return self._reached.has_image(image)

    def workspace_problem(self, provider: str, workspace: Path) -> str | None:
        return self._node.workspace_problem(provider, workspace)

    def start_container(self, spec: ContainerSpec) -> str:
        return self._reached.start_container(spec)

    def stop_container(self, container_id: str) -> None:
        self._reached.stop_container(container_id)

    def remove_container(self, container_id: str) -> None:
        self._reached.remove_container(container_id)

    def discard_container(self, container_id: str) -> None:
        self._reached.discard_container(container_id)

    def remove_abandoned_networks(self) -> None:
        self._reached.remove_abandoned_networks()

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None:
        return self._reached.release_network(container_id)

    def inspect_container(self, container_id: str) -> ContainerInfo:
        return self._reached.inspect_container(container_id)

    def list_managed_containers(self) -> list[ContainerInfo]:
        return self._reached.list_managed_containers()

    def stream_logs(self, container_id: str) -> Iterator[str]:
        return self._reached.stream_logs(container_id)

    def read_ended_log(self, container_id: str, max_bytes: int) -> Iterator[str]:
        return self._reached.read_ended_log(container_id, max_bytes)

    def check_disk_space_bytes(self, path: Path) -> int:
        return self._reached.check_disk_space_bytes(path)
