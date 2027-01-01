from dataclasses import dataclass
from typing import Literal

from nightdokk.core.models import (
    BranchFetch,
    BranchFetchFailed,
    BranchFetchFailedReason,
    BranchFetchRefused,
    OrchestratorRunState,
    ProfileUnreadableReason,
    RoundsExhaustedReason,
    StepFailedReason,
    WorkflowFailure,
)
from nightdokk.core.pull_request_checks import PullRequestState
from nightdokk.core.run_pull_requests import PullRequestFacts
from nightdokk.core.run_returns import (
    MAX_RETURNS,
    ChecksFailed,
    MentionRefused,
    RequestProblem,
    ReturnReason,
    source_of,
)
from nightdokk.core.run_stages import RunFacts, WorkOutcome, work_outcome
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

NO_COMMITS = RunFacts(head=None)


@dataclass(frozen=True)
class WorkFacts:
    state: SessionState
    may_still_run: bool = False
    has_conversation: bool = False
    lost_remark: ReturnReason | None = None
    fetch: BranchFetch | None = None


@dataclass(frozen=True)
class MoveFacts:
    run_state: OrchestratorRunState
    step_id: str
    work: WorkFacts | None
    returns: int = 0
    commits: RunFacts = NO_COMMITS
    is_checked: bool = False
    needs_approval: bool = False
    approved: bool = False
    profile_error: str | None = None
    pull_request: PullRequestFacts | None = None


@dataclass(frozen=True)
class Wait:
    pass


@dataclass(frozen=True)
class Follow:
    state: Literal[OrchestratorRunState.RUNNING, OrchestratorRunState.PAUSED_LIMIT]


@dataclass(frozen=True)
class StartWork:
    pass


@dataclass(frozen=True)
class ContinueWork:
    reason: ReturnReason


@dataclass(frozen=True)
class StartNewAgent:
    reason: ReturnReason
    is_return: bool
    refused_since: MentionRefused | None = None
    is_settled: bool = False


@dataclass(frozen=True)
class Publish:
    commit: str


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


type SettledMove = Wait | Follow | Publish | AskForApproval | Complete | Cancel | Fail
type Move = SettledMove | StartWork | ContinueWork | StartNewAgent


def next_move(facts: MoveFacts) -> Move:
    work = facts.work
    if (over := _ended_on_github(facts.pull_request)) is not None:
        return over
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
    if work.lost_remark is not None and facts.profile_error is None:
        return _replace_lost(work.lost_remark, work.fetch)
    if work.state != SessionState.COMPLETED:
        if facts.profile_error is not None:
            return Fail(ProfileUnreadableReason(error=facts.profile_error))
        return Fail(StepFailedReason(step_id=facts.step_id))
    if isinstance(work.fetch, BranchFetchRefused):
        return _send_back(facts, work, MentionRefused(work.fetch.report))
    return _after_hand_over(facts, work)


def _replace_lost(remark: ReturnReason, fetch: BranchFetch) -> Move:
    if not isinstance(fetch, BranchFetchRefused):
        is_settled = isinstance(remark, MentionRefused)
        return StartNewAgent(remark, is_return=False, is_settled=is_settled)
    refused = MentionRefused(fetch.report)
    if isinstance(remark, MentionRefused):
        return StartNewAgent(refused, is_return=False)
    return StartNewAgent(remark, is_return=False, refused_since=refused)


def _ended_on_github(pull_request: PullRequestFacts | None) -> Complete | Cancel | None:
    state = None if pull_request is None else pull_request.state
    if state == PullRequestState.MERGED:
        return Complete()
    return Cancel() if state == PullRequestState.CLOSED else None


def _unpublished(facts: MoveFacts) -> Publish | Complete | None:
    pull_request, head = facts.pull_request, facts.commits.head
    if pull_request is None:
        return None
    if head is None or not pull_request.has_work:
        return Complete()
    return None if pull_request.wanted == head else Publish(head)


def _conflict_goes_back(facts: MoveFacts) -> bool:
    pull_request = facts.pull_request
    if pull_request is None or not pull_request.has_conflict:
        return False
    waits_for_you = facts.run_state == OrchestratorRunState.WAITING_INPUT
    is_ready = waits_for_you or work_outcome(facts.commits) == WorkOutcome.FINISH
    return pull_request.may_fix_conflict or not is_ready


def _after_hand_over(facts: MoveFacts, work: WorkFacts) -> Move:
    if facts.profile_error is not None:
        return Fail(ProfileUnreadableReason(error=facts.profile_error))
    if (unpublished := _unpublished(facts)) is not None:
        return unpublished
    if facts.pull_request is not None and facts.pull_request.is_merging:
        return Wait()
    if facts.pull_request is not None and facts.pull_request.has_comments:
        return _send_back(facts, work, RequestProblem(facts.commits.head, "comments"))
    if _conflict_goes_back(facts):
        return _send_back(facts, work, RequestProblem(facts.commits.head, "conflict"))
    on_github = facts.pull_request is not None
    is_checked = on_github or facts.is_checked
    outcome = work_outcome(facts.commits) if is_checked else WorkOutcome.FINISH
    if outcome == WorkOutcome.WAIT_FOR_CHECKS:
        return Wait()
    if outcome == WorkOutcome.BACK_TO_WORK and facts.commits.head is not None:
        return _send_back(facts, work, ChecksFailed(facts.commits.head))
    if on_github or (facts.needs_approval and not facts.approved):
        return AskForApproval()
    return Complete()


def _send_back(facts: MoveFacts, work: WorkFacts, reason: ReturnReason) -> Move:
    source = source_of(reason)
    pressed = facts.pull_request is not None and facts.pull_request.may_fix_conflict
    you_asked = source == "comments" or (source == "conflict" and pressed)
    if facts.returns >= MAX_RETURNS and not you_asked:
        rounds = facts.returns + 1
        return Fail(RoundsExhaustedReason(step_id=facts.step_id, rounds=rounds, cause=source))
    if facts.profile_error is not None:
        return Fail(ProfileUnreadableReason(error=facts.profile_error))
    if work.has_conversation:
        return ContinueWork(reason)
    return StartNewAgent(reason, is_return=True)
