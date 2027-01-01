from dataclasses import dataclass
from uuid import UUID

from pydantic import AwareDatetime, Field

from nightdokk.core.models import CommitSha, DomainModel, RoundsCause, Session

MAX_RETURNS = 6


@dataclass(frozen=True)
class ChecksFailed:
    commit: CommitSha


@dataclass(frozen=True)
class MentionRefused:
    report: str


type ReturnReason = ChecksFailed | MentionRefused


class RunReturn(DomainModel):
    run_id: UUID
    number: int = Field(ge=1)
    source: RoundsCause
    commit_sha: CommitSha | None = None
    report: str | None = None
    session_id: UUID
    created_at: AwareDatetime


def source_of(reason: ReturnReason) -> RoundsCause:
    return "checks" if isinstance(reason, ChecksFailed) else "forbidden_mention"


def run_return(reason: ReturnReason, number: int, session: Session) -> RunReturn:
    if session.orchestrator is None:
        raise ValueError("Only the session of a run can take its work back")
    return RunReturn(
        run_id=session.orchestrator.run_id,
        number=number,
        source=source_of(reason),
        commit_sha=reason.commit if isinstance(reason, ChecksFailed) else None,
        report=reason.report if isinstance(reason, MentionRefused) else None,
        session_id=session.id,
        created_at=session.created_at,
    )
