from dataclasses import dataclass
from uuid import UUID

from nightdokk.core.container_load import ContainerCeiling


@dataclass(frozen=True)
class ContainerLoad:
    cpu: float | None
    memory_bytes: int | None


@dataclass(frozen=True)
class SessionLoad:
    session_id: UUID
    current: ContainerLoad | None
    peak: ContainerLoad


@dataclass(frozen=True)
class RunResources:
    ceiling: ContainerCeiling | None
    sessions: list[SessionLoad]
