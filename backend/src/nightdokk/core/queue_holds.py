from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Literal

from pydantic import AwareDatetime

from nightdokk.core.models import DomainModel, LimitWindow

RESET_MARGIN = timedelta(minutes=1)


class QueueHold(DomainModel):
    kind: Literal["disk_full", "image_missing", "usage_limit"]
    provider: str | None = None
    message: str
    until: AwareDatetime | None = None


class RunQueue(DomainModel):
    holds: tuple[QueueHold, ...]


def limit_hold(
    provider: str, windows: Iterable[LimitWindow], resets: Iterable[datetime], now: datetime
) -> QueueHold | None:
    used_up = [
        window.resets_at
        for window in windows
        if window.provider == provider
        and window.remaining_pct == 0.0
        and window.resets_at is not None
    ]
    until = max((reset + RESET_MARGIN for reset in (*used_up, *resets)), default=now)
    if until <= now:
        return None
    message = f"The usage limit of {provider} is reached"
    return QueueHold(kind="usage_limit", provider=provider, message=message, until=until)
