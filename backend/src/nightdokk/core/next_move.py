from dataclasses import dataclass
from typing import Literal

from nightdokk.core.models import (
    BranchFetch,
    BranchFetchFailed,
    BranchFetchFailedReason,
    BranchFetchRefused,
    CommitSha,
    OrchestratorRunState,
    ProfileUnreadableReason,
    RoundsCause,
    RoundsExhaustedReason,
    StepFailedReason,
    WorkflowFailure,
)
from nightdokk.core.run_stages import MAX_WORK_ROUNDS, RunFacts, WorkOutcome, work_outcome
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

NO_COMMITS = RunFacts(head=None)


@dataclass(frozen=True)
class WorkFacts:
    state: SessionState
    may_still_run: bool = False
    fetch: BranchFetch | None = None


@dataclass(frozen=True)
class MoveFacts:
    run_state: OrchestratorRunState
    step_id: str
    work: WorkFacts | None
    rounds: int = 0
    commits: RunFacts = NO_COMMITS
    is_checked: bool = False
    needs_approval: bool = False
    approved: bool = False
    profile_error: str | None = None


@dataclass(frozen=True)
class ChecksFailed:
    commit: CommitSha


@dataclass(frozen=True)
class MentionRefused:
    report: str


type ReturnReason = ChecksFailed | MentionRefused


@dataclass(frozen=True)
class Wait:
    pass


@dataclass(frozen=True)
class Follow:
    state: Literal[OrchestratorRunState.RUNNING, OrchestratorRunState.PAUSED_LIMIT]


@dataclass(frozen=True)
class StartWork:
    reason: ReturnReason | None = None


@dataclass(frozen=True)
class AskForApproval:
    pass


@dataclass(frozen=True)
class Complete:
    pass


@dataclass(frozen=True)
class Cancel:
    pass


@dataclass(frozen=True)
class Fail:
    reason: WorkflowFailure


type SettledMove = Wait | Follow | AskForApproval | Complete | Cancel | Fail
type Move = SettledMove | StartWork


def next_move(facts: MoveFacts) -> Move:
    work = facts.work
    if work is None:
        return StartWork()
    if work.state not in TERMINAL_STATES:
        return _follow(facts.run_state, work.state)
    if work.may_still_run:
        return Wait()
    if work.state == SessionState.CANCELLED:
        return Cancel()
    return _after_work(facts, work)


def _follow(run: OrchestratorRunState, work: SessionState) -> Move:
    paused = work == SessionState.PAUSED_LIMIT
    if paused and run == OrchestratorRunState.RUNNING:
        return Follow(OrchestratorRunState.PAUSED_LIMIT)
    if not paused and run == OrchestratorRunState.PAUSED_LIMIT:
        return Follow(OrchestratorRunState.RUNNING)
    return Wait()


def _after_work(facts: MoveFacts, work: WorkFacts) -> Move:
    if work.fetch is None:
        return Wait()
    if isinstance(work.fetch, BranchFetchFailed):
        return Fail(BranchFetchFailedReason(step_id=facts.step_id, error=work.fetch.error))
    if work.state != SessionState.COMPLETED:
        if facts.profile_error is not None:
            return Fail(ProfileUnreadableReason(error=facts.profile_error))
        return Fail(StepFailedReason(step_id=facts.step_id))
    if isinstance(work.fetch, BranchFetchRefused):
        return _send_back(facts, MentionRefused(work.fetch.report), "forbidden_mention")
    return _after_hand_over(facts)


def _after_hand_over(facts: MoveFacts) -> Move:
    if facts.profile_error is not None:
        return Fail(ProfileUnreadableReason(error=facts.profile_error))
    outcome = work_outcome(facts.commits) if facts.is_checked else WorkOutcome.FINISH
    if outcome == WorkOutcome.WAIT_FOR_CHECKS:
        return Wait()
    if outcome == WorkOutcome.BACK_TO_WORK and facts.commits.head is not None:
        return _send_back(facts, ChecksFailed(facts.commits.head), "checks")
    if facts.needs_approval and not facts.approved:
        return AskForApproval()
    return Complete()


def _send_back(facts: MoveFacts, reason: ReturnReason, cause: RoundsCause) -> Move:
    if facts.rounds >= MAX_WORK_ROUNDS:
        return Fail(RoundsExhaustedReason(step_id=facts.step_id, rounds=facts.rounds, cause=cause))
    if facts.profile_error is not None:
        return Fail(ProfileUnreadableReason(error=facts.profile_error))
    return StartWork(reason)
