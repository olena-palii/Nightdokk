from collections.abc import Iterable, Mapping, Sequence
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field

from nightdokk.core.approvals import OpenApproval, open_approval
from nightdokk.core.models import (
    BranchFetchFailedReason,
    CancellingReason,
    DomainModel,
    LaunchFailedReason,
    NoConnectionReason,
    NodeUnavailableReason,
    OrchestratorRun,
    OrchestratorRunState,
    ProfileUnreadableReason,
    RetriesExhaustedReason,
    RetryingReason,
    RoundsExhaustedReason,
    Session,
    SessionFailedReason,
    StepFailedReason,
    UsageLimitReason,
)
from nightdokk.core.ports import RunRecords, TokenCounts
from nightdokk.core.queue_holds import HeldReason, QueueHold
from nightdokk.core.run_requests import WITHOUT_ANSWER, RunPullRequest, request_question
from nightdokk.core.run_stages import RunStage, skipped_stages, stage
from nightdokk.core.sign_ins import SignedOutReason
from nightdokk.core.start_pace import OverloadedReason
from nightdokk.core.state_machine import TERMINAL_STATES, WORKING_STATES, SessionState

PauseReason = (
    UsageLimitReason
    | NodeUnavailableReason
    | NoConnectionReason
    | SignedOutReason
    | OverloadedReason
    | RetryingReason
)
SessionReason = Annotated[
    SessionFailedReason | CancellingReason | PauseReason, Field(discriminator="kind")
]
WorkflowReason = Annotated[
    LaunchFailedReason
    | StepFailedReason
    | BranchFetchFailedReason
    | RetriesExhaustedReason
    | RoundsExhaustedReason
    | ProfileUnreadableReason
    | CancellingReason
    | HeldReason
    | PauseReason,
    Field(discriminator="kind"),
]

NO_USAGE = TokenCounts(0, 0)


class OpenQuestion(DomainModel):
    session_id: UUID
    id: int = Field(ge=1)
    prompt: str


class StepEffort(DomainModel):
    session_id: UUID
    models: tuple[str, ...]
    usage: TokenCounts


class RunBase(DomainModel):
    id: UUID
    project_id: UUID
    node_id: UUID
    title: str
    state: SessionState
    usage: TokenCounts
    session_ids: tuple[UUID, ...]
    question: OpenQuestion | None
    tags: tuple[str, ...]
    created_at: AwareDatetime
    started_at: AwareDatetime | None
    finished_at: AwareDatetime | None
    updated_at: AwareDatetime


class SessionRun(RunBase):
    kind: Literal["session"] = "session"
    reason: SessionReason | None
    provider: str
    agent: str
    archiving: bool
    archived_at: AwareDatetime | None


class WorkflowRun(RunBase):
    kind: Literal["workflow"] = "workflow"
    reason: WorkflowReason | None
    current_step_id: str | None
    approval: OpenApproval | None
    pull_request: RunPullRequest | None
    stage: RunStage
    skipped_stages: tuple[RunStage, ...]
    steps: tuple[StepEffort, ...]


Run = Annotated[SessionRun | WorkflowRun, Field(discriminator="kind")]


def add_counts(counts: Iterable[TokenCounts]) -> TokenCounts:
    listed = list(counts)
    return TokenCounts(
        input_tokens=sum(entry.input_tokens for entry in listed),
        output_tokens=sum(entry.output_tokens for entry in listed),
        cache_read_tokens=sum(entry.cache_read_tokens for entry in listed),
        cache_write_tokens=sum(entry.cache_write_tokens for entry in listed),
    )


def _is_being_stopped(session: Session) -> bool:
    return session.cancelling or (session.archiving and session.state in WORKING_STATES)


def _waits_for_podman(session: Session) -> bool:
    problem = session.recovery.problem
    return session.ending and problem is not None and problem.kind == "node_unavailable"


def _has_no_connection(session: Session) -> bool:
    problem = session.recovery.problem
    waits = session.state in (SessionState.RUNNING, SessionState.PAUSED_LIMIT)
    return waits and problem is not None and problem.kind == "no_connection"


def _pause_reason(session: Session) -> PauseReason | None:
    if session.archiving or session.archived_at is not None:
        return None
    if _waits_for_podman(session):
        return NodeUnavailableReason()
    if _has_no_connection(session):
        return NoConnectionReason()
    if session.paused_limit is None:
        return None
    resume_at, problem = session.paused_limit.resume_at, session.recovery.problem
    if problem is None:
        return UsageLimitReason(resume_at=resume_at)
    if problem.kind == "node_unavailable":
        return NodeUnavailableReason()
    if problem.kind == "signed_out":
        return SignedOutReason(provider=session.provider)
    if problem.kind == "overloaded":
        return OverloadedReason(provider=session.provider, resume_at=resume_at)
    return RetryingReason(resume_at=resume_at, error=problem.error)


def _session_reason(session: Session) -> SessionReason | None:
    if _is_being_stopped(session):
        return CancellingReason()
    paused = _pause_reason(session)
    if paused is not None:
        return paused
    if session.state == SessionState.FAILED:
        return SessionFailedReason(error=session.error_message)
    return None


QUESTION_UNAVAILABLE = "This question is no longer available."


def _question(session: Session | None, prompts: Mapping[UUID, str]) -> OpenQuestion | None:
    if session is None or session.question_id is None:
        return None
    prompt = prompts.get(session.id, QUESTION_UNAVAILABLE)
    return OpenQuestion(session_id=session.id, id=session.question_id, prompt=prompt)


def _session_run(session: Session, records: RunRecords) -> SessionRun:
    return SessionRun(
        id=session.id,
        project_id=session.project_id,
        node_id=session.node_id,
        title=session.title,
        state=session.state,
        reason=_session_reason(session),
        usage=records.usage.get(session.id, NO_USAGE),
        session_ids=(session.id,),
        question=_question(session, records.questions),
        tags=records.tags.get(session.id, ()),
        created_at=session.created_at,
        started_at=session.started_at,
        finished_at=session.finished_at,
        updated_at=session.updated_at,
        provider=session.provider,
        agent=session.agent,
        archiving=session.archiving,
        archived_at=session.archived_at,
    )


def _may_still_run(run: OrchestratorRun, step: Session) -> bool:
    cancelled = run.state == OrchestratorRunState.CANCELLED
    return cancelled and step.archiving and step.state not in TERMINAL_STATES


def _workflow_reason(run: OrchestratorRun, steps: Sequence[Session]) -> WorkflowReason | None:
    if steps and (_is_being_stopped(steps[-1]) or _may_still_run(run, steps[-1])):
        return CancellingReason()
    latest = _pause_reason(steps[-1]) if steps else None
    paused = run.state == OrchestratorRunState.PAUSED_LIMIT
    reconnects = run.state == OrchestratorRunState.RUNNING and latest == NoConnectionReason()
    waits = paused or reconnects or isinstance(latest, NodeUnavailableReason)
    if waits and latest is not None:
        return latest
    return run.failure


def _request(run: OrchestratorRun, records: RunRecords, *, works: bool) -> RunPullRequest | None:
    request = records.pull_requests.get(run.id)
    if request is None:
        return None
    question = request_question(request, records.facts[run.id], run.state)
    about_checks = question is not None and question in WITHOUT_ANSWER
    return request.validated_copy(question=None if works and about_checks else question)


def _workflow_run(
    run: OrchestratorRun,
    steps: Sequence[Session],
    records: RunRecords,
) -> WorkflowRun:
    state = SessionState(run.state.value)
    asking = steps[-1] if steps and steps[-1].question_id is not None else None
    asking = None if state in TERMINAL_STATES else asking
    facts = records.facts[run.id]
    works = bool(steps) and steps[-1].state not in TERMINAL_STATES
    request = _request(run, records, works=works)
    asks = asking is not None or (request is not None and request.question is not None)
    state = SessionState.WAITING_INPUT if asks else state
    ready = open_approval(run, steps)
    finished = ready is not None or run.state == OrchestratorRunState.COMPLETED
    started = [step.started_at for step in steps if step.started_at is not None]
    return WorkflowRun(
        id=run.id,
        project_id=run.project_id,
        node_id=run.node_id,
        title=run.name,
        state=state,
        reason=_workflow_reason(run, steps),
        usage=add_counts(records.usage.get(step.id, NO_USAGE) for step in steps),
        session_ids=tuple(step.id for step in steps),
        question=_question(asking, records.questions),
        tags=records.tags.get(run.id, ()),
        created_at=run.created_at,
        started_at=min(started, default=None),
        finished_at=run.updated_at if state in TERMINAL_STATES else None,
        updated_at=run.updated_at,
        current_step_id=run.current_step_id,
        approval=ready if request is None else None,
        pull_request=request,
        stage=RunStage.WORK if works else stage(facts, finished=finished),
        skipped_stages=skipped_stages(facts, finished=finished),
        steps=tuple(
            StepEffort(
                session_id=step.id,
                models=records.models.get(step.id, ()),
                usage=records.usage.get(step.id, NO_USAGE),
            )
            for step in steps
        ),
    )


def build_runs(records: RunRecords) -> list[SessionRun | WorkflowRun]:
    steps: dict[UUID, list[Session]] = {run.id: [] for run in records.workflows}
    singles: list[SessionRun | WorkflowRun] = []
    for session in records.sessions:
        if session.orchestrator is None:
            singles.append(_session_run(session, records))
        elif session.orchestrator.run_id in steps:
            steps[session.orchestrator.run_id].append(session)
        else:
            raise ValueError(f"Session {session.id} belongs to a run that was not read")
    workflows = [_workflow_run(run, steps[run.id], records) for run in records.workflows]
    return sorted([*singles, *workflows], key=lambda run: (run.created_at, run.id), reverse=True)


def with_hold(
    run: SessionRun | WorkflowRun, holds: Mapping[UUID, QueueHold]
) -> SessionRun | WorkflowRun:
    hold = holds.get(run.id)
    if hold is None or run.state != SessionState.QUEUED:
        return run
    return run.validated_copy(reason=HeldReason(hold=hold))


def without_node(run: SessionRun | WorkflowRun) -> SessionRun | WorkflowRun:
    if run.state not in WORKING_STATES or isinstance(run.reason, CancellingReason):
        return run
    return run.validated_copy(reason=NodeUnavailableReason())
