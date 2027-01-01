from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal, Protocol

from pydantic import AwareDatetime

from nightdokk.core.models import DomainModel, LimitWindow

SIGN_IN_WAIT = timedelta(hours=1)
TRY_TIME = timedelta(minutes=10)
RESET_MARGIN = timedelta(minutes=1)
RESUME_TIME = timedelta(minutes=10)


class QueueHold(DomainModel):
    kind: Literal["disk_full", "image_missing", "signed_out", "usage_limit"]
    provider: str | None = None
    message: str
    until: AwareDatetime | None = None


class RunQueue(DomainModel):
    holds: tuple[QueueHold, ...]


@dataclass(frozen=True)
class ProviderEvidence:
    limit_resets: tuple[datetime, ...] = ()
    signed_out_at: datetime | None = None
    worked_since: bool = False
    running: tuple[datetime, ...] = ()
    starting: tuple[datetime, ...] = ()


class QueueEvidencePort(Protocol):
    def of_provider(self, provider: str) -> ProviderEvidence: ...


def limit_hold(
    provider: str, windows: Iterable[LimitWindow], evidence: ProviderEvidence, now: datetime
) -> QueueHold | None:
    resets = [
        window.resets_at + RESET_MARGIN
        for window in windows
        if window.provider == provider
        and window.remaining_pct == 0.0
        and window.resets_at is not None
        and window.resets_at + RESET_MARGIN > now
    ]
    resumes = [
        reset + RESET_MARGIN
        for reset in evidence.limit_resets
        if reset + RESET_MARGIN + RESUME_TIME > now
    ]
    if not resets and not resumes:
        return None
    message = f"The usage limit of {provider} is reached"
    return QueueHold(
        kind="usage_limit", provider=provider, message=message, until=max(resets + resumes)
    )


def sign_in_hold(provider: str, evidence: ProviderEvidence, now: datetime) -> QueueHold | None:
    signed_out_at = evidence.signed_out_at
    if signed_out_at is None or evidence.worked_since:
        return None
    if any(begun + TRY_TIME <= now for begun in evidence.running):
        return None
    tries = [begun + TRY_TIME for begun in evidence.running]
    starts = [created + SIGN_IN_WAIT for created in evidence.starting]
    until = max([signed_out_at + SIGN_IN_WAIT, *tries, *starts])
    if until <= now:
        return None
    message = f"{provider} was signed out in its last session. Sign in: npm run auth:{provider}"
    return QueueHold(kind="signed_out", provider=provider, message=message, until=until)
