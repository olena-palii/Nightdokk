from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol

from nightdokk.core.models import ResumeProblem


@dataclass(frozen=True)
class ConnectionLostEvent:
    message: str
    kind: Literal["connection_lost"] = "connection_lost"


@dataclass(frozen=True)
class ReconnectingEvent:
    message: str
    kind: Literal["reconnecting"] = "reconnecting"


class StartRefusedError(Exception):
    def __init__(self, problem: ResumeProblem | None = None) -> None:
        super().__init__("The agent may not start now")
        self.problem = problem


class AwakeClockPort(Protocol):
    def now(self) -> datetime: ...

    def awake_seconds(self) -> float: ...


class ConnectionPort(Protocol):
    def reaches(self, host: str) -> bool: ...


class ConnectionsPort(Protocol):
    def note_start(self, name: str) -> None: ...

    def check(self, names: Collection[str]) -> None: ...

    def check_now(self, name: str) -> bool: ...

    def holds(self, name: str) -> bool: ...

    def broke_since(self, name: str, moment: datetime) -> bool: ...
