from nightdokk.core.models import LimitWindow, Node
from nightdokk.core.ports import NodeRepositoryPort
from nightdokk.core.provider_limits import LimitRepositoryPort


class CatalogService:
    def __init__(self, nodes: NodeRepositoryPort, limits: LimitRepositoryPort) -> None:
        self._nodes = nodes
        self._limits = limits

    def list_nodes(self) -> list[Node]:
        return self._nodes.list_nodes()

    def list_limits(self) -> list[LimitWindow]:
        return self._limits.list_limits()
