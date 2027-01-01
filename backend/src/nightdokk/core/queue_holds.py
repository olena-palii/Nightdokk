from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Literal

from pydantic import AwareDatetime

from nightdokk.core.models import DomainModel, LimitWindow, Session

RESET_MARGIN = timedelta(minutes=1)
NUMBERS_LAST = timedelta(hours=2)


class QueueHold(DomainModel):
    kind: Literal[
        "disk_full",
        "disk_unchecked",
        "image_missing",
        "image_unchecked",
        "usage_limit",
        "signed_out",
        "overloaded",
    ]
    provider: str | None = None
    message: str
    until: AwareDatetime | None = None


class HeldReason(DomainModel):
    kind: Literal["held"] = "held"
    hold: QueueHold


class RunQueue(DomainModel):
    holds: tuple[QueueHold, ...]


def _limit_ends(session: Session) -> list[datetime]:
    recovery = session.recovery
    if recovery.overloads:
        return []
    return [end for end in (recovery.limit_reset, recovery.next_limit_try) if end is not None]


def _waits_to_continue(session: Session, now: datetime) -> bool:
    paused = session.paused_limit
    return bool(_limit_ends(session)) and paused is not None and paused.resume_at <= now


def _is_used_up(window: LimitWindow, now: datetime) -> bool:
    is_old = window.source == "provider_telemetry" and now - window.updated_at > NUMBERS_LAST
    return window.remaining_pct == 0.0 and not is_old


def limit_hold(
    provider: str, windows: Iterable[LimitWindow], sessions: Iterable[Session], now: datetime
) -> QueueHold | None:
    used_up = [
        window.resets_at
        for window in windows
        if window.provider == provider and _is_used_up(window, now) and window.resets_at is not None
    ]
    limited = [session for session in sessions if session.provider == provider]
    resets = [end for session in limited for end in _limit_ends(session)]
    until = max((reset + RESET_MARGIN for reset in (*used_up, *resets)), default=now)
    if until > now:
        message = f"The usage limit of {provider} is reached"
        return QueueHold(kind="usage_limit", provider=provider, message=message, until=until)
    if any(_waits_to_continue(session, now) for session in limited):
        message = f"Runs paused for the usage limit of {provider} continue first"
        return QueueHold(kind="usage_limit", provider=provider, message=message)
    return None
