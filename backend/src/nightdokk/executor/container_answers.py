import logging
from typing import Any
from uuid import UUID

from nightdokk.adapters.podman import LocalPodmanNode
from nightdokk.adapters.podman_stats import PodmanContainerLoad
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.ports import ContainerInfo, ContainerSpec
from nightdokk.executor.channel import Handler
from nightdokk.executor.folders import DataFolder
from nightdokk.executor.handlers import answering
from nightdokk.executor.messages import (
    Ceiling,
    ContainerId,
    ContainerOrder,
    ContainerState,
    ContainerStates,
    Load,
    LoadReading,
    NetworkReport,
    Nothing,
    RefusedHost,
    RefusedHosts,
    WorkspaceAnswer,
    WorkspaceQuestion,
)
from nightdokk.executor.podman_failures import asked

_logger = logging.getLogger(__name__)
_NOT_REMOVED = "Not every abandoned network is removed"


def _state(found: ContainerInfo) -> ContainerState:
    return ContainerState(
        id=found.id,
        attempt=found.attempt,
        session=found.session_id,
        running=found.running,
        started=found.started,
        network_open=found.network_open,
        exit_code=found.exit_code,
    )


class ContainerAnswers:
    def __init__(
        self, node_id: UUID, node: LocalPodmanNode, load: PodmanContainerLoad, data: DataFolder
    ) -> None:
        self._node_id = node_id
        self._node = node
        self._load = load
        self._data = data
        self._foreign: set[str] = set()

    @property
    def handlers(self) -> tuple[Handler[Any, Any], ...]:
        return (
            answering(
                "container.workspace_problem",
                WorkspaceQuestion,
                WorkspaceAnswer,
                self._workspace_problem,
            ),
            answering("container.create", ContainerOrder, ContainerId, self._create),
            answering("container.start", ContainerId, Nothing, self._start),
            answering("container.stop", ContainerId, Nothing, self._stop),
            answering("container.remove", ContainerId, Nothing, self._remove),
            answering("container.discard", ContainerId, Nothing, self._discard),
            answering("container.list", Nothing, ContainerStates, self._list),
            answering("container.inspect", ContainerId, ContainerState, self._inspect),
            answering(
                "container.release_network", ContainerId, NetworkReport, self._release_network
            ),
            answering("container.ceiling", Nothing, Ceiling, self._read_ceiling),
            answering("container.load", Nothing, Load, self._read_load),
            answering("network.remove_abandoned", Nothing, Nothing, self._remove_abandoned),
        )

    def _workspace_problem(self, question: WorkspaceQuestion) -> WorkspaceAnswer:
        workspace = self._data.workspace(question.workspace)
        return WorkspaceAnswer(problem=self._node.workspace_problem(question.provider, workspace))

    def _create(self, order: ContainerOrder) -> ContainerId:
        spec = ContainerSpec(
            order.owner.id,
            self._node_id,
            order.image,
            self._data.workspace(order.workspace),
            self._data.artifacts_of(order.owner),
            order.command,
            order.provider,
            EgressPolicy(frozenset(order.hosts)),
            order.needs_graphics,
        )
        created = asked(self._node, lambda: self._node.create_container(spec, order.attempt))
        return ContainerId(container=created)

    def _start(self, which: ContainerId) -> Nothing:
        container = which.container
        asked(self._node, lambda: self._node.start_created_container(container), container)
        return Nothing()

    def _stop(self, which: ContainerId) -> Nothing:
        asked(self._node, lambda: self._node.stop_container(which.container))
        return Nothing()

    def _remove(self, which: ContainerId) -> Nothing:
        asked(self._node, lambda: self._node.remove_container(which.container))
        return Nothing()

    def _discard(self, which: ContainerId) -> Nothing:
        asked(self._node, lambda: self._node.discard_container(which.container))
        return Nothing()

    def _is_own(self, found: ContainerInfo) -> bool:
        if found.node_id == self._node_id:
            return True
        if found.id not in self._foreign:
            self._foreign.add(found.id)
            _logger.warning("Container %s belongs to the node %s", found.id, found.node_id)
        return False

    def _list(self, _: Nothing) -> ContainerStates:
        found = asked(self._node, self._node.list_managed_containers)
        return ContainerStates(
            containers=tuple(_state(each) for each in found if self._is_own(each))
        )

    def _inspect(self, which: ContainerId) -> ContainerState:
        container = which.container
        return _state(asked(self._node, lambda: self._node.inspect_container(container), container))

    def _release_network(self, which: ContainerId) -> NetworkReport:
        found = asked(self._node, lambda: self._node.release_network(which.container))
        if found is None:
            return NetworkReport(blocked=None)
        hosts = tuple(RefusedHost(host=each.host, count=each.count) for each in found.hosts)
        return NetworkReport(blocked=RefusedHosts(hosts=hosts, more_hosts=found.more_hosts))

    def _read_ceiling(self, _: Nothing) -> Ceiling:
        ceiling = self._load.ceiling()
        return Ceiling(cpus=ceiling.cpus, memory_bytes=ceiling.memory_bytes)

    def _read_load(self, _: Nothing) -> Load:
        readings = tuple(
            LoadReading(
                container=each.container_id,
                session=each.session_id,
                cpu_micros=each.cpu_nanos // 1000,
                taken_micros=each.taken_nanos // 1000,
                memory_bytes=each.memory_bytes,
            )
            for each in asked(self._node, self._load.read)
        )
        return Load(readings=readings)

    def _remove_abandoned(self, _: Nothing) -> Nothing:
        def remove() -> None:
            try:
                self._node.remove_abandoned_networks()
            except ExceptionGroup as group:
                failures: tuple[Exception, ...] = group.exceptions
                named = "; ".join(map(str, failures))
                raise RuntimeError(f"{_NOT_REMOVED}: {named}") from group

        asked(self._node, remove)
        return Nothing()
