from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum

from pydantic import Field

from nightdokk.core.models import CommitSha, DomainModel

NO_CHECKS_AFTER = timedelta(minutes=15)
SILENT_AFTER = timedelta(hours=2)
OTHER_HEAD_AFTER = timedelta(minutes=5)


class PullRequestState(StrEnum):
    OPEN = "open"
    CLOSED = "closed"
    MERGED = "merged"


class CheckOutcome(StrEnum):
    PASSED = "passed"
    FAILED = "failed"
    BROKEN = "broken"
    PENDING = "pending"


class CheckResult(DomainModel):
    name: str
    outcome: CheckOutcome
    url: str | None = None
    may_be_required: bool = True


class PullRequestReading(DomainModel):
    state: PullRequestState
    head: CommitSha
    has_conflict: bool | None
    checks: tuple[CheckResult, ...] = ()
    all_listed: bool = True
    required: frozenset[str] = frozenset()


class Verdict(StrEnum):
    CLOSED = "closed"
    MERGED = "merged"
    OTHER_HEAD = "other_head"
    CONFLICT = "conflict"
    FAILED = "failed"
    BROKEN = "broken"
    NO_CHECKS = "no_checks"
    SILENT = "silent"
    WAITING = "waiting"
    PASSED = "passed"


class Judgement(DomainModel):
    verdict: Verdict
    checks: tuple[str, ...] = Field(default=())


_ENDED = {
    PullRequestState.CLOSED: Verdict.CLOSED,
    PullRequestState.MERGED: Verdict.MERGED,
}


def _named(reading: PullRequestReading, outcome: CheckOutcome) -> tuple[str, ...]:
    found = (check.name for check in reading.checks if check.outcome == outcome)
    return tuple(sorted(set(found)))


def _unfinished(reading: PullRequestReading) -> tuple[str, ...]:
    missing = reading.required - {each.name for each in reading.checks if each.may_be_required}
    return tuple(sorted({*_named(reading, CheckOutcome.PENDING), *missing}))


def _while_unfinished(reading: PullRequestReading, waited: timedelta) -> Judgement:
    if not reading.checks and reading.all_listed and waited >= NO_CHECKS_AFTER:
        return Judgement(verdict=Verdict.NO_CHECKS)
    if waited >= SILENT_AFTER:
        return Judgement(verdict=Verdict.SILENT, checks=_unfinished(reading))
    return Judgement(verdict=Verdict.WAITING, checks=_unfinished(reading))


def judge(reading: PullRequestReading, commit: CommitSha, waited: timedelta) -> Judgement:
    if reading.state in _ENDED:
        return Judgement(verdict=_ENDED[reading.state])
    if reading.head != commit:
        late = waited >= OTHER_HEAD_AFTER
        return Judgement(verdict=Verdict.OTHER_HEAD if late else Verdict.WAITING)
    if reading.has_conflict:
        return Judgement(verdict=Verdict.CONFLICT)
    is_known = reading.has_conflict is not None and reading.all_listed
    if not is_known or not reading.checks or _unfinished(reading):
        return _while_unfinished(reading, waited)
    for outcome, verdict in (
        (CheckOutcome.FAILED, Verdict.FAILED),
        (CheckOutcome.BROKEN, Verdict.BROKEN),
    ):
        if names := _named(reading, outcome):
            return Judgement(verdict=verdict, checks=names)
    return Judgement(verdict=Verdict.PASSED)


_LATE = (Verdict.OTHER_HEAD, Verdict.NO_CHECKS, Verdict.SILENT)


@dataclass(frozen=True)
class Wait:
    commit: CommitSha
    since: datetime
    judgement: Judgement | None


def judge_wait(
    reading: PullRequestReading, wait: Wait, now: datetime
) -> tuple[Judgement, datetime]:
    judgement = judge(reading, wait.commit, now - wait.since)
    before = Verdict.WAITING if wait.judgement is None else wait.judgement.verdict
    is_still_late = before in _LATE and before == judgement.verdict
    if before == Verdict.WAITING or is_still_late:
        return judgement, wait.since
    return judge(reading, wait.commit, timedelta()), now
