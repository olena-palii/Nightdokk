from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol


@dataclass(frozen=True)
class ConnectionLostEvent:
    message: str
    kind: Literal["connection_lost"] = "connection_lost"


@dataclass(frozen=True)
class ReconnectingEvent:
    message: str
    kind: Literal["reconnecting"] = "reconnecting"


class ConnectionPort(Protocol):
    def reaches(self, host: str) -> bool: ...


class ConnectionsPort(Protocol):
    def check(self, names: Collection[str]) -> None: ...

    def holds(self, name: str) -> bool: ...

    def is_down(self, name: str) -> bool: ...

    def broke_since(self, name: str, moment: datetime) -> bool: ...
