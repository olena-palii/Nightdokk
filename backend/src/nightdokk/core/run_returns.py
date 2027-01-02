from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, Field

from nightdokk.core.models import CommitSha, DomainModel, RoundsCause, Session

MAX_RETURNS = 6


@dataclass(frozen=True)
class ChecksFailed:
    commit: CommitSha | None


@dataclass(frozen=True)
class MentionRefused:
    report: str


@dataclass(frozen=True)
class RequestProblem:
    commit: CommitSha | None
    source: Literal["conflict", "comments"]


type ReturnReason = ChecksFailed | MentionRefused | RequestProblem


@dataclass(frozen=True)
class TakenOver:
    session: Session
    new_agent: bool


class RunReturn(DomainModel):
    run_id: UUID
    number: int = Field(ge=1)
    source: RoundsCause
    commit_sha: CommitSha | None = None
    report: str | None = None
    session_id: UUID
    new_agent: bool
    created_at: AwareDatetime


def source_of(reason: ReturnReason) -> RoundsCause:
    if isinstance(reason, RequestProblem):
        return reason.source
    return "checks" if isinstance(reason, ChecksFailed) else "forbidden_mention"


def reason_of(returned: RunReturn) -> ReturnReason:
    if returned.source == "checks":
        return ChecksFailed(returned.commit_sha)
    if returned.source != "forbidden_mention":
        return RequestProblem(returned.commit_sha, returned.source)
    return MentionRefused(returned.report or "")


def lost_remark(last: Session, returns: Sequence[RunReturn]) -> ReturnReason | None:
    if not returns or not last.recovery.conversation_lost:
        return None
    continued = returns[-1].session_id == last.id and not returns[-1].new_agent
    return reason_of(returns[-1]) if continued else None


def returns_in_a_row(returns: Sequence[RunReturn], checks_passed: Mapping[CommitSha, bool]) -> int:
    count = 0
    for returned in reversed(returns):
        passed = returned.commit_sha is not None and checks_passed.get(returned.commit_sha)
        if returned.source == "comments" or passed:
            break
        count += 1
    return count


def in_one_line(returned: RunReturn) -> str:
    if returned.source == "forbidden_mention":
        return "the commits had a secret or something this repository must not mention"
    if returned.source == "conflict":
        return "the work had a conflict with the newest main branch"
    if returned.source == "comments":
        return "people wrote comments on the pull request"
    named = "" if returned.commit_sha is None else f" of commit {returned.commit_sha}"
    return f"the automatic checks{named} failed"


def run_return(
    reason: ReturnReason, number: int, taken: TakenOver, now: AwareDatetime
) -> RunReturn:
    session = taken.session
    if session.orchestrator is None:
        raise ValueError("Only the session of a run can take its work back")
    return RunReturn(
        run_id=session.orchestrator.run_id,
        number=number,
        source=source_of(reason),
        commit_sha=None if isinstance(reason, MentionRefused) else reason.commit,
        report=reason.report if isinstance(reason, MentionRefused) else None,
        session_id=session.id,
        new_agent=taken.new_agent,
        created_at=now,
    )
