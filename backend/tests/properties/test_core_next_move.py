from dataclasses import replace
from typing import assert_never

import pytest
from hypothesis import given
from hypothesis import strategies as st

from demo.fakes import NOW
from nightdokk.core.models import (
    BranchFetchDone,
    BranchFetchFailed,
    BranchFetchRefused,
    OrchestratorRunState,
    RoundsExhaustedReason,
)
from nightdokk.core.next_move import (
    AskForApproval,
    Cancel,
    Complete,
    ContinueWork,
    Fail,
    Follow,
    Move,
    MoveFacts,
    Publish,
    StartNewAgent,
    StartWork,
    Wait,
    WorkFacts,
    next_move,
)
from nightdokk.core.pull_request_checks import PullRequestState
from nightdokk.core.run_pull_requests import PullRequestFacts
from nightdokk.core.run_returns import MAX_RETURNS, ChecksFailed, MentionRefused, RequestProblem
from nightdokk.core.run_stages import RunFacts, transition_run
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

HEAD = "a" * 40
Run = OrchestratorRunState
DONE = BranchFetchDone(kind="fetched", at=NOW, head=HEAD)
BROKEN = BranchFetchFailed(at=NOW, error="diverged")
REFUSED = BranchFetchRefused(at=NOW, report="a name")
UNHANDED = RunFacts(head=HEAD)
UNCHECKED = RunFacts(head=HEAD, handed_over=frozenset({HEAD}))
GREEN = UNCHECKED.validated_copy(checks_passed={HEAD: True})
RED = UNCHECKED.validated_copy(checks_passed={HEAD: False})

ENDED = MoveFacts(
    run_state=Run.RUNNING,
    step_id="implement",
    work=WorkFacts(SessionState.COMPLETED, fetch=DONE),
    returns=0,
    commits=GREEN,
    is_checked=True,
    needs_approval=True,
)
LOST = ChecksFailed("b" * 40)

PULL_REQUESTS = st.builds(
    PullRequestFacts,
    state=st.none() | st.sampled_from(PullRequestState),
    wanted=st.sampled_from([None, HEAD, "b" * 40]),
    has_work=st.booleans(),
    has_conflict=st.booleans(),
    may_fix_conflict=st.booleans(),
    has_comments=st.booleans(),
)
WORK = st.builds(
    WorkFacts,
    state=st.sampled_from(SessionState),
    may_still_run=st.booleans(),
    fetch=st.sampled_from([None, DONE, BROKEN, REFUSED]),
    has_conversation=st.booleans(),
    lost_remark=st.sampled_from([None, LOST, MentionRefused("an older report")]),
)
FACTS = st.builds(
    MoveFacts,
    run_state=st.sampled_from([Run.RUNNING, Run.PAUSED_LIMIT, Run.WAITING_INPUT]),
    step_id=st.just("implement"),
    work=st.none() | WORK,
    returns=st.integers(min_value=0, max_value=MAX_RETURNS + 1),
    commits=st.sampled_from([RunFacts(head=None), UNHANDED, UNCHECKED, GREEN, RED]),
    is_checked=st.booleans(),
    needs_approval=st.booleans(),
    approved=st.booleans(),
    profile_error=st.sampled_from([None, "damaged"]),
)
ON_GITHUB = st.builds(replace, FACTS, pull_request=PULL_REQUESTS)
ANY = FACTS | ON_GITHUB
OPEN = PullRequestFacts(PullRequestState.OPEN, HEAD, has_work=True)


def _target(move: Move) -> OrchestratorRunState | None:
    match move:
        case Wait() | Publish():
            return None
        case Follow(state):
            return state
        case StartWork() | ContinueWork() | StartNewAgent():
            return Run.RUNNING
        case AskForApproval():
            return Run.WAITING_INPUT
        case Complete():
            return Run.COMPLETED
        case Cancel():
            return Run.CANCELLED
        case Fail():
            return Run.FAILED
        case _:
            assert_never(move)


def _ended(facts: MoveFacts) -> bool:
    work = facts.work
    return work is None or (work.state in TERMINAL_STATES and not work.may_still_run)


@given(ANY)
def test_every_move_is_one_the_run_may_make(facts: MoveFacts) -> None:
    target = _target(next_move(facts))
    if target is not None and not (facts.run_state == target == Run.WAITING_INPUT):
        assert transition_run(facts.run_state, target) == target


def _ended_on_github(facts: MoveFacts) -> bool:
    return facts.pull_request is not None and facts.pull_request.state in ("closed", "merged")


@given(ANY)
def test_nothing_starts_or_ends_while_the_agent_may_still_work(facts: MoveFacts) -> None:
    if not _ended(facts) and not _ended_on_github(facts):
        assert isinstance(next_move(facts), Wait | Follow)


@given(FACTS)
def test_work_goes_on_only_for_a_reason_and_within_the_limit(facts: MoveFacts) -> None:
    move = next_move(facts)
    if isinstance(move, StartWork):
        assert facts.work is None
    if not isinstance(move, ContinueWork | StartNewAgent):
        return
    assert facts.work is not None
    assert facts.profile_error is None
    if isinstance(move, StartNewAgent) and not move.is_return:
        refused = MentionRefused(REFUSED.report) if facts.work.fetch == REFUSED else None
        was_mention = isinstance(facts.work.lost_remark, MentionRefused)
        assert move.is_settled == (was_mention and refused is None)
        if was_mention and refused is not None:
            assert (move.reason, move.refused_since) == (refused, None)
        else:
            assert (move.reason, move.refused_since) == (facts.work.lost_remark, refused)
        return
    assert facts.work.state == SessionState.COMPLETED
    assert facts.returns < MAX_RETURNS
    assert isinstance(move, ContinueWork) == facts.work.has_conversation
    if isinstance(move.reason, ChecksFailed):
        assert (facts.is_checked or facts.pull_request is not None, facts.commits) == (True, RED)
    else:
        assert move.reason == MentionRefused(REFUSED.report)
        assert facts.work.fetch == REFUSED


@given(FACTS)
def test_only_finished_work_that_is_not_red_is_shown_or_completed(facts: MoveFacts) -> None:
    move = next_move(facts)
    if not isinstance(move, AskForApproval | Complete):
        return
    assert facts.work is not None
    assert (facts.work.state, facts.work.fetch) == (SessionState.COMPLETED, DONE)
    assert not facts.is_checked or facts.commits not in (RED, UNCHECKED)
    assert isinstance(move, Complete) == (facts.approved or not facts.needs_approval)


def test_a_run_without_work_starts_it() -> None:
    assert next_move(replace(ENDED, work=None, returns=0)) == StartWork()


def test_a_run_follows_the_pause_of_its_agent() -> None:
    paused = replace(ENDED, work=WorkFacts(SessionState.PAUSED_LIMIT))
    assert next_move(paused) == Follow(Run.PAUSED_LIMIT)
    assert next_move(replace(paused, run_state=Run.PAUSED_LIMIT)) == Wait()
    resumed = replace(ENDED, work=WorkFacts(SessionState.RUNNING), run_state=Run.PAUSED_LIMIT)
    assert next_move(resumed) == Follow(Run.RUNNING)
    assert next_move(replace(resumed, run_state=Run.RUNNING)) == Wait()


def test_finished_work_waits_for_its_container_its_commits_and_its_checks() -> None:
    stopping = WorkFacts(SessionState.COMPLETED, may_still_run=True)
    assert next_move(replace(ENDED, work=stopping)) == Wait()
    assert next_move(replace(ENDED, work=WorkFacts(SessionState.COMPLETED))) == Wait()
    assert next_move(replace(ENDED, commits=UNCHECKED)) == Wait()


def test_green_work_is_shown_and_completed_once_you_approve() -> None:
    assert next_move(ENDED) == AskForApproval()
    assert next_move(replace(ENDED, approved=True)) == Complete()
    assert next_move(replace(ENDED, needs_approval=False)) == Complete()
    assert next_move(replace(ENDED, commits=RED, is_checked=False)) == AskForApproval()


def test_each_reason_to_return_to_work_is_named() -> None:
    red = replace(ENDED, commits=RED, returns=MAX_RETURNS - 1)
    refused = replace(red, work=WorkFacts(SessionState.COMPLETED, fetch=REFUSED))
    assert next_move(red) == StartNewAgent(ChecksFailed(HEAD), is_return=True)
    assert next_move(refused) == StartNewAgent(MentionRefused("a name"), is_return=True)
    for facts, reason in ((red, ChecksFailed(HEAD)), (refused, MentionRefused("a name"))):
        assert facts.work is not None
        knows = replace(facts, work=replace(facts.work, has_conversation=True))
        assert next_move(knows) == ContinueWork(reason)


def test_a_new_agent_takes_over_a_lost_conversation_also_in_the_last_round() -> None:
    lost = WorkFacts(SessionState.FAILED, fetch=DONE, has_conversation=True, lost_remark=LOST)
    last_round = replace(ENDED, work=lost, returns=MAX_RETURNS)
    assert next_move(last_round) == StartNewAgent(LOST, is_return=False)
    assert next_move(replace(last_round, work=replace(lost, fetch=None))) == Wait()
    again = replace(lost, fetch=REFUSED, lost_remark=MentionRefused("an older report"))
    newest = StartNewAgent(MentionRefused(REFUSED.report), is_return=False)
    assert next_move(replace(last_round, work=again)) == newest
    assert isinstance(next_move(replace(last_round, profile_error="damaged")), Fail)


def test_each_reason_to_fail_is_named() -> None:
    def kind(facts: MoveFacts) -> str:
        move = next_move(facts)
        assert isinstance(move, Fail)
        return move.reason.kind

    red = replace(ENDED, commits=RED, returns=MAX_RETURNS)
    failed = WorkFacts(SessionState.FAILED, fetch=REFUSED)
    assert kind(replace(ENDED, work=failed)) == "step_failed"
    assert kind(replace(ENDED, work=failed, profile_error="damaged")) == "profile_unreadable"
    assert kind(replace(ENDED, work=replace(failed, fetch=BROKEN))) == "branch_fetch_failed"
    assert kind(replace(ENDED, profile_error="damaged")) == "profile_unreadable"
    assert kind(replace(red, returns=1, profile_error="damaged")) == "profile_unreadable"
    assert kind(red) == "rounds_exhausted"
    exhausted = RoundsExhaustedReason(step_id="implement", rounds=7, cause="checks")
    assert next_move(red) == Fail(exhausted)


def test_a_cancelled_agent_cancels_its_run() -> None:
    assert next_move(replace(ENDED, work=WorkFacts(SessionState.CANCELLED))) == Cancel()


@given(ON_GITHUB)
def test_only_github_ends_a_run_whose_work_is_on_github(facts: MoveFacts) -> None:
    move, pull_request = next_move(facts), facts.pull_request
    assert pull_request is not None
    if pull_request.state == "merged":
        assert move == Complete()
    elif pull_request.state == "closed":
        assert move == Cancel()
    elif move == Complete():
        assert facts.commits.head is None or not pull_request.has_work


@given(ON_GITHUB)
def test_only_finished_work_that_github_lacks_is_published(facts: MoveFacts) -> None:
    move = next_move(facts)
    if isinstance(move, Publish):
        assert facts.work is not None
        assert facts.pull_request is not None
        assert (facts.work.state, facts.work.fetch) == (SessionState.COMPLETED, DONE)
        assert facts.pull_request.wanted != move.commit == facts.commits.head
        assert facts.pull_request.has_work


@given(ON_GITHUB)
def test_a_conflict_goes_back_by_itself_only_before_the_work_is_ready(facts: MoveFacts) -> None:
    move = next_move(facts)
    sent = isinstance(move, ContinueWork | StartNewAgent)
    if sent and isinstance(move.reason, RequestProblem) and move.reason.source == "conflict":
        assert facts.pull_request is not None
        assert facts.pull_request.has_conflict
        assert move.reason.commit == facts.commits.head
        is_ready = facts.run_state == Run.WAITING_INPUT or facts.commits == GREEN
        assert facts.pull_request.may_fix_conflict or not is_ready


@given(ON_GITHUB)
def test_work_on_github_is_shown_only_when_its_own_commit_passed(facts: MoveFacts) -> None:
    if next_move(facts) == AskForApproval():
        assert facts.pull_request is not None
        assert facts.pull_request.wanted == facts.commits.head
        assert facts.commits in (GREEN, UNHANDED)


def test_work_goes_to_github_waits_there_and_is_shown() -> None:
    new = replace(ENDED, commits=UNCHECKED, pull_request=PullRequestFacts(None, None, True))
    assert next_move(new) == Publish(HEAD)
    assert next_move(replace(new, pull_request=OPEN)) == Wait()
    assert next_move(replace(new, pull_request=OPEN, commits=GREEN)) == AskForApproval()
    red = replace(new, pull_request=OPEN, commits=RED, run_state=Run.WAITING_INPUT)
    assert next_move(red) == StartNewAgent(ChecksFailed(HEAD), is_return=True)
    nothing = PullRequestFacts(None, None, has_work=False)
    assert next_move(replace(new, pull_request=nothing)) == Complete()


def test_a_conflict_waits_for_you_once_the_work_is_ready() -> None:
    conflict = replace(OPEN, has_conflict=True)
    going = replace(ENDED, commits=UNCHECKED, pull_request=conflict)
    back = StartNewAgent(RequestProblem(HEAD, "conflict"), is_return=True)
    assert next_move(going) == back
    going = replace(going, commits=GREEN)
    assert next_move(going) == AskForApproval()
    ready = replace(going, run_state=Run.WAITING_INPUT)
    assert next_move(ready) == AskForApproval()
    pressed = replace(conflict, may_fix_conflict=True)
    assert next_move(replace(ready, pull_request=pressed)) == back
    assert next_move(replace(ready, pull_request=pressed, returns=MAX_RETURNS)) == back
    assert next_move(replace(ready, commits=RED)) == StartNewAgent(
        ChecksFailed(HEAD), is_return=True
    )


@pytest.mark.parametrize("run", [Run.RUNNING, Run.WAITING_INPUT])
def test_comments_go_back_at_any_time_and_use_up_no_round(run: Run) -> None:
    commented = replace(OPEN, has_comments=True, has_conflict=True)
    facts = replace(
        ENDED, run_state=run, commits=GREEN, pull_request=commented, returns=MAX_RETURNS
    )

    assert next_move(facts) == StartNewAgent(RequestProblem(HEAD, "comments"), is_return=True)
