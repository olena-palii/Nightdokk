from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from nightdokk.core.models import LimitWindow, LimitWindowKind


@dataclass(frozen=True)
class LimitReading:
    window_kind: LimitWindowKind
    remaining_pct: float
    resets_at: datetime | None


@dataclass(frozen=True)
class LimitQuestion:
    command: tuple[str, ...]
    input_lines: tuple[str, ...]
    read_answer: Callable[[str], tuple[LimitReading, ...] | None]


@dataclass(frozen=True)
class LimitRequest:
    provider: str
    image: str
    hosts: frozenset[str]
    question: LimitQuestion


class LimitAskerPort(Protocol):
    def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]: ...


class LimitRepositoryPort(Protocol):
    def upsert_limit(self, window: LimitWindow) -> None: ...

    def replace_telemetry(
        self, provider: str, asked_at: datetime, windows: Sequence[LimitWindow]
    ) -> None: ...

    def list_limits(self) -> list[LimitWindow]: ...
