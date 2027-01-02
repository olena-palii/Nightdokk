from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

from nightdokk.core.models import LimitWindow, LimitWindowKind

NUMBERS_LAST = timedelta(hours=2)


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


def is_used_up(window: LimitWindow, now: datetime) -> bool:
    is_old = window.source == "provider_telemetry" and now - window.updated_at > NUMBERS_LAST
    return window.remaining_pct == 0.0 and not is_old


class LimitAskerPort(Protocol):
    def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]: ...


class LimitRepositoryPort(Protocol):
    def upsert_limit(self, window: LimitWindow) -> None: ...

    def replace_telemetry(
        self, provider: str, asked_at: datetime, windows: Sequence[LimitWindow]
    ) -> None: ...

    def list_limits(self) -> list[LimitWindow]: ...
