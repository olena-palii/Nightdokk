from typing import Protocol
from uuid import UUID

from nightdokk.features.resource_usage.models import ContainerLoad


class ResourceUsageRepositoryPort(Protocol):
    def raise_peaks(self, loads: dict[UUID, ContainerLoad]) -> None: ...

    def run_peaks(self, run_id: UUID) -> dict[UUID, ContainerLoad] | None: ...
