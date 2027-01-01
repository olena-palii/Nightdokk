from dataclasses import replace
from typing import assert_never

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
    StartNewAgent,
    StartWork,
    Wait,
    WorkFacts,
    next_move,
)
from nightdokk.core.run_returns import MAX_RETURNS, ChecksFailed, MentionRefused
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


def _target(move: Move) -> OrchestratorRunState | None:
    match move:
        case Wait():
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


@given(FACTS)
def test_every_move_is_one_the_run_may_make(facts: MoveFacts) -> None:
    target = _target(next_move(facts))
    if target is not None and not (facts.run_state == target == Run.WAITING_INPUT):
        assert transition_run(facts.run_state, target) == target


@given(FACTS)
def test_nothing_starts_or_ends_while_the_agent_may_still_work(facts: MoveFacts) -> None:
    if not _ended(facts):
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
        assert (facts.is_checked, facts.commits) == (True, RED)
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
