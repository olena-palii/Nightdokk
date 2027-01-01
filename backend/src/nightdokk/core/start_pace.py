from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Literal

from pydantic import AwareDatetime, Field

from nightdokk.core.models import DomainModel
from nightdokk.core.ports import (
    CompletedEvent,
    ProviderEvent,
    RateLimitEvent,
    ToolCallEvent,
    WaitingInputEvent,
)
from nightdokk.core.run_capacity import MAX_WORKING_RUNS

OVERLOAD_PAUSE = timedelta(minutes=2)
WORKING_STARTS = 2


class OverloadedReason(DomainModel):
    kind: Literal["overloaded"] = "overloaded"
    provider: str
    resume_at: AwareDatetime


class StartPace(DomainModel):
    fewer: int = Field(default=0, ge=0)
    lowered_at: int = Field(default=0, ge=0)
    worked: int = Field(default=0, ge=0)
    overloaded_at: AwareDatetime | None = None

    def is_pausing(self, now: datetime) -> bool:
        if self.overloaded_at is None:
            return False
        return timedelta() <= now - self.overloaded_at < OVERLOAD_PAUSE

    def pause_ends(self, now: datetime) -> datetime | None:
        if self.overloaded_at is None or not self.is_pausing(now):
            return None
        return self.overloaded_at + OVERLOAD_PAUSE

    def is_usual(self, now: datetime) -> bool:
        return not self.fewer and not self.is_pausing(now)

    def has_room(self, starting: int, now: datetime) -> bool:
        if self.is_usual(now):
            return True
        return not self.is_pausing(now) and starting < max(1, MAX_WORKING_RUNS - self.fewer)

    def after_overload(self, agent: int, newest: int, now: datetime) -> "StartPace":
        if agent <= self.lowered_at:
            return self.validated_copy(overloaded_at=now)
        fewer = min(self.fewer + 1, MAX_WORKING_RUNS - 1)
        return StartPace(fewer=fewer, lowered_at=newest, overloaded_at=now)

    def after_working_start(self, agent: int) -> "StartPace":
        if not self.fewer or agent <= self.lowered_at:
            return self
        if self.worked + 1 < WORKING_STARTS:
            return self.validated_copy(worked=self.worked + 1)
        return self.validated_copy(fewer=self.fewer - 1, worked=0)


def shows_overload(events: Iterable[ProviderEvent]) -> bool:
    return any(isinstance(event, RateLimitEvent) and event.overloaded for event in events)


def shows_work(events: Iterable[ProviderEvent]) -> bool:
    return any(
        isinstance(event, (ToolCallEvent, WaitingInputEvent, CompletedEvent)) for event in events
    )
