from collections.abc import Callable, Iterable
from datetime import datetime
from enum import StrEnum
from typing import Literal, Protocol
from uuid import UUID

from nightdokk.core.models import DomainModel, StopKind
from nightdokk.core.ports import (
    CompletedEvent,
    ProviderEvent,
    RateLimitEvent,
    StopEvent,
    ToolCallEvent,
    WaitingInputEvent,
)
from nightdokk.core.start_pace import StartPace


class SignedOutReason(DomainModel):
    kind: Literal["signed_out"] = "signed_out"
    provider: str


class SignIn(DomainModel):
    provider: str
    shown_by: int = 0
    works: bool | None = None
    signed_in_at: int = 0

    @property
    def is_signed_out(self) -> bool:
        return self.works is False

    @property
    def may_try(self) -> bool:
        return not self.is_signed_out or self.signed_in_at > self.shown_by


class StartAnswer(StrEnum):
    MAY_START = "may_start"
    NEEDS_SIGN_IN = "needs_sign_in"
    AFTER_THE_TRY = "after_the_try"
    AFTER_AN_OVERLOAD = "after_an_overload"


class SignInRepositoryPort(Protocol):
    def get_sign_in(self, provider: str) -> SignIn: ...

    def note_start(self, session_id: UUID, provider: str) -> None: ...

    def note_shown(self, session_id: UUID, provider: str, works: bool) -> None: ...

    def note_overload(self, session_id: UUID, provider: str, now: datetime) -> None: ...

    def note_work(self, session_id: UUID, provider: str) -> None: ...

    def note_mark(self, provider: str, mark: str) -> None: ...

    def note_sign_in(self, provider: str) -> None: ...

    def answer_start(
        self, provider: str, session_id: UUID | None, now: Callable[[], datetime]
    ) -> StartAnswer: ...

    def get_pace(self, provider: str) -> StartPace: ...

    def note_held_start(
        self, session_id: UUID, provider: str, now: Callable[[], datetime]
    ) -> StartAnswer: ...


def shown_sign_in(events: Iterable[ProviderEvent]) -> bool | None:
    for event in events:
        match event:
            case StopEvent(stop=StopKind.SIGN_IN):
                return False
            case RateLimitEvent(overloaded=True):
                pass
            case ToolCallEvent() | WaitingInputEvent() | CompletedEvent() | RateLimitEvent():
                return True
            case _:
                pass
    return None
