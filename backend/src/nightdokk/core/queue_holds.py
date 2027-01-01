from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Literal

from pydantic import AwareDatetime

from nightdokk.core.models import DomainModel, LimitWindow, Session

RESET_MARGIN = timedelta(minutes=1)


class QueueHold(DomainModel):
    kind: Literal["disk_full", "image_missing", "usage_limit"]
    provider: str | None = None
    message: str
    until: AwareDatetime | None = None


class RunQueue(DomainModel):
    holds: tuple[QueueHold, ...]


def one_of_each(holds: Iterable[QueueHold]) -> tuple[QueueHold, ...]:
    return tuple({(hold.kind, hold.provider): hold for hold in holds}.values())


def _waits_to_continue(session: Session, now: datetime) -> bool:
    paused = session.paused_limit
    is_limited = session.recovery.limit_reset is not None
    return is_limited and paused is not None and paused.resume_at <= now


def limit_hold(
    provider: str, windows: Iterable[LimitWindow], sessions: Iterable[Session], now: datetime
) -> QueueHold | None:
    used_up = [
        window.resets_at
        for window in windows
        if window.provider == provider
        and window.remaining_pct == 0.0
        and window.resets_at is not None
    ]
    limited = [session for session in sessions if session.provider == provider]
    resets = [reset for session in limited if (reset := session.recovery.limit_reset) is not None]
    until = max((reset + RESET_MARGIN for reset in (*used_up, *resets)), default=now)
    if until > now:
        message = f"The usage limit of {provider} is reached"
        return QueueHold(kind="usage_limit", provider=provider, message=message, until=until)
    if any(_waits_to_continue(session, now) for session in limited):
        message = f"Runs paused for the usage limit of {provider} continue first"
        return QueueHold(kind="usage_limit", provider=provider, message=message)
    return None
