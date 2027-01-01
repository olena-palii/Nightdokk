import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum

from pydantic import Field

from nightdokk.core.models import CommitSha, DomainModel

NO_CHECKS_AFTER = timedelta(minutes=15)
SILENT_AFTER = timedelta(hours=2)
OTHER_HEAD_AFTER = timedelta(minutes=5)
LOG_CHARS = 10_000

_NOISE = re.compile(r"^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?|\x1b\[[0-9;]*[A-Za-z]", re.MULTILINE)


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
    title: str = ""
    merged_as: CommitSha | None = None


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


WITHOUT_ANSWER = (Verdict.BROKEN, Verdict.NO_CHECKS, Verdict.SILENT)


class Judgement(DomainModel):
    verdict: Verdict
    checks: tuple[str, ...] = Field(default=())
    passed: int = Field(default=0, ge=0)
    total: int = Field(default=0, ge=0)
    conflict: bool = False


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
    if waited >= SILENT_AFTER and (failed := _named(reading, CheckOutcome.FAILED)):
        return Judgement(verdict=Verdict.FAILED, checks=failed)
    if waited >= SILENT_AFTER:
        return Judgement(verdict=Verdict.SILENT, checks=_unfinished(reading))
    return Judgement(verdict=Verdict.WAITING, checks=_unfinished(reading))


def judge(reading: PullRequestReading, commit: CommitSha, waited: timedelta) -> Judgement:
    judgement = _judge(reading, commit, waited)
    if reading.head != commit:
        return judgement
    passed = _named(reading, CheckOutcome.PASSED)
    names = {check.name for check in reading.checks} | reading.required
    return judgement.validated_copy(
        passed=len(passed), total=len(names), conflict=reading.has_conflict is True
    )


def _judge(reading: PullRequestReading, commit: CommitSha, waited: timedelta) -> Judgement:
    if reading.state in _ENDED:
        return Judgement(verdict=_ENDED[reading.state])
    if reading.head != commit:
        late = waited >= OTHER_HEAD_AFTER
        return Judgement(verdict=Verdict.OTHER_HEAD if late else Verdict.WAITING)
    unfinished = not reading.checks or not reading.all_listed or _unfinished(reading)
    failed = _named(reading, CheckOutcome.FAILED)
    if reading.has_conflict and (unfinished or not failed):
        return Judgement(verdict=Verdict.CONFLICT)
    if unfinished or reading.has_conflict is None:
        return _while_unfinished(reading, waited)
    for outcome, verdict in (
        (CheckOutcome.FAILED, Verdict.FAILED),
        (CheckOutcome.BROKEN, Verdict.BROKEN),
    ):
        if names := _named(reading, outcome):
            return Judgement(verdict=verdict, checks=names)
    return Judgement(verdict=Verdict.PASSED)


def _failed_part(log: str, limit: int) -> str:
    lines = _NOISE.sub("", log).splitlines()
    errors = [number for number, line in enumerate(lines) if line.startswith("##[error]")]
    text = "\n".join(lines[: errors[-1] + 1] if errors else lines)
    return text if len(text) <= limit else "…" + text[len(text) - limit :]


def failed_log(failed: Sequence[tuple[CheckResult, str]]) -> str:
    limit = LOG_CHARS // max(len(failed), 1)
    return "\n\n".join(
        f"The check {check.name} failed. {check.url or 'It has no page.'}\n"
        f"{_failed_part(log, limit) or 'Its log is not available.'}"
        for check, log in failed
    )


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
    has_failed_late = before == Verdict.SILENT and judgement.verdict == Verdict.FAILED
    if before == Verdict.WAITING or is_still_late or has_failed_late:
        return judgement, wait.since
    return judge(reading, wait.commit, timedelta()), now
