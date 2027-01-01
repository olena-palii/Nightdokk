from dataclasses import dataclass
from typing import Protocol
from uuid import UUID


@dataclass(frozen=True)
class ContainerReading:
    container_id: str
    session_id: UUID
    cpu_nanos: int
    taken_nanos: int
    memory_bytes: int


@dataclass(frozen=True)
class ContainerCeiling:
    cpus: int
    memory_bytes: int


class ContainerLoadPort(Protocol):
    def ceiling(self) -> ContainerCeiling: ...

    def read(self) -> list[ContainerReading]: ...
