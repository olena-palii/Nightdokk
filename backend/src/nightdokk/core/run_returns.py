from collections.abc import Sequence
from dataclasses import dataclass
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


type ReturnReason = ChecksFailed | MentionRefused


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
    return "checks" if isinstance(reason, ChecksFailed) else "forbidden_mention"


def reason_of(returned: RunReturn) -> ReturnReason:
    if returned.source == "checks":
        return ChecksFailed(returned.commit_sha)
    return MentionRefused(returned.report or "")


def lost_remark(last: Session, returns: Sequence[RunReturn]) -> ReturnReason | None:
    if not returns or not last.recovery.conversation_lost:
        return None
    continued = returns[-1].session_id == last.id and not returns[-1].new_agent
    return reason_of(returns[-1]) if continued else None


def in_one_line(returned: RunReturn) -> str:
    if returned.source == "forbidden_mention":
        return "the commits had a secret or something this repository must not mention"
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
        commit_sha=reason.commit if isinstance(reason, ChecksFailed) else None,
        report=reason.report if isinstance(reason, MentionRefused) else None,
        session_id=session.id,
        new_agent=taken.new_agent,
        created_at=now,
    )
