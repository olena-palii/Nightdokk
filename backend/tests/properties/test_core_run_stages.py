from collections.abc import Iterator

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core import run_stages
from nightdokk.core.models import OrchestratorRunState
from nightdokk.core.run_stages import (
    IssueFact,
    RunFacts,
    RunStage,
    WorkOutcome,
    checks_remark,
    new_agent_prompt,
    skipped_stages,
    stage,
    transition_run,
    work_outcome,
)
from nightdokk.core.state_machine import InvalidTransitionError

COMMITS = [c * 40 for c in "abcd"]
NEW_COMMIT = "e" * 40

LIFECYCLE: dict[str, set[str]] = {
    "queued": {"running", "failed", "cancelled"},
    "running": {
        "queued",
        "running",
        "waiting_input",
        "paused_limit",
        "completed",
        "failed",
        "cancelled",
    },
    "paused_limit": {"running", "waiting_input", "completed", "failed", "cancelled"},
    "waiting_input": {"running", "completed", "failed", "cancelled"},
    "completed": set(),
    "failed": {"cancelled"},
    "cancelled": set(),
}

commits = st.sampled_from(COMMITS)
issues = st.builds(IssueFact, id=st.sampled_from(["1", "2", "3"]), decided=st.booleans())
facts = st.builds(
    RunFacts,
    head=st.none() | commits,
    handed_over=st.frozensets(commits),
    checks_passed=st.dictionaries(commits, st.booleans()),
    unchecked=st.frozensets(commits),
    reviewed=st.frozensets(commits),
    issues=st.lists(issues, max_size=4).map(tuple),
)


def _only_head_facts(facts: RunFacts) -> RunFacts:
    head = facts.head
    return facts.validated_copy(
        handed_over=frozenset(c for c in facts.handed_over if c == head),
        checks_passed={c: v for c, v in facts.checks_passed.items() if c == head},
        unchecked=frozenset(c for c in facts.unchecked if c == head),
        reviewed=frozenset(c for c in facts.reviewed if c == head),
    )


def _green(facts: RunFacts) -> bool:
    return facts.head is not None and facts.checks_passed.get(facts.head) is True


def _may_pass(facts: RunFacts) -> bool:
    continued = facts.head in facts.unchecked and facts.head not in facts.checks_passed
    return _green(facts) or continued


@pytest.fixture(scope="module", params=[False, True], ids=["agent review missing", "built"])
def built(request: pytest.FixtureRequest) -> Iterator[bool]:
    is_built = bool(request.param)
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(run_stages, "AGENT_REVIEW_IS_BUILT", is_built)
        yield is_built


def test_temporary_until_agent_review_is_built_its_gate_stands_open() -> None:
    commit = COMMITS[0]
    unread = RunFacts(head=commit, handed_over=frozenset({commit}), checks_passed={commit: True})

    assert run_stages.AGENT_REVIEW_IS_BUILT is False
    assert stage(unread, finished=True) == RunStage.REVIEW
    assert skipped_stages(unread, finished=True) == (RunStage.AGENT_REVIEW,)


@given(facts=facts)
def test_finished_work_goes_to_you_only_when_every_gate_holds_for_its_commit(
    built: bool, facts: RunFacts
) -> None:
    gates = (
        _may_pass(facts)
        and (facts.head in facts.reviewed or not built)
        and all(issue.decided for issue in facts.issues)
    )
    handed_over = facts.head in facts.handed_over
    assert (stage(facts, finished=True) == RunStage.REVIEW) == (gates or not handed_over)


@given(facts=facts)
def test_a_run_that_is_not_finished_never_stands_in_you(built: bool, facts: RunFacts) -> None:
    assert stage(facts) != RunStage.REVIEW
    assert skipped_stages(facts) == ()


@given(facts=facts)
def test_finished_work_without_a_commit_goes_to_you_and_passes_no_gate(
    built: bool, facts: RunFacts
) -> None:
    if facts.head not in facts.handed_over:
        assert stage(facts, finished=True) == RunStage.REVIEW
        assert skipped_stages(facts, finished=True) == (RunStage.CHECKS, RunStage.AGENT_REVIEW)


@given(facts=facts, finished=st.booleans())
def test_a_gate_is_skipped_exactly_when_the_run_is_past_it_without_passing(
    built: bool, facts: RunFacts, finished: bool
) -> None:
    skipped = skipped_stages(facts, finished=finished)
    if stage(facts, finished=finished) != RunStage.REVIEW:
        assert skipped == ()
    else:
        assert (RunStage.CHECKS in skipped) == (
            not _green(_only_head_facts(facts)) or (facts.head not in facts.handed_over)
        )
        read = facts.head in facts.handed_over and facts.head in facts.reviewed
        assert (RunStage.AGENT_REVIEW in skipped) != read


@given(facts)
def test_agent_review_starts_only_after_green_checks_or_your_word(facts: RunFacts) -> None:
    if stage(facts) == RunStage.AGENT_REVIEW:
        assert _may_pass(facts)


@given(facts)
def test_checks_always_follow_handed_over_work(facts: RunFacts) -> None:
    if stage(facts) != RunStage.WORK:
        assert facts.head is not None
        assert facts.head in facts.handed_over


@given(facts)
def test_without_a_verdict_for_the_current_commit_the_run_stays_in_checks(
    facts: RunFacts,
) -> None:
    head = facts.head or COMMITS[0]
    pending = facts.validated_copy(
        head=head,
        handed_over=facts.handed_over | {head},
        checks_passed={c: v for c, v in facts.checks_passed.items() if c != head},
        unchecked=facts.unchecked - {head},
    )
    assert stage(pending) == RunStage.CHECKS


@given(facts)
def test_a_red_verdict_sends_the_run_back_to_work_until_it_is_recorded_green(
    facts: RunFacts,
) -> None:
    head = facts.head or COMMITS[0]
    handed_over = facts.validated_copy(head=head, handed_over=facts.handed_over | {head})
    red = handed_over.validated_copy(checks_passed={**facts.checks_passed, head: False})
    assert stage(red) == RunStage.WORK
    green = red.validated_copy(checks_passed={**red.checks_passed, head: True})
    assert stage(green, finished=True) in {RunStage.AGENT_REVIEW, RunStage.REVIEW}


@given(facts, st.booleans())
def test_facts_for_other_commits_do_not_count(facts: RunFacts, finished: bool) -> None:
    only_head = _only_head_facts(facts)
    assert stage(facts, finished=finished) == stage(only_head, finished=finished)


@given(facts)
def test_a_new_commit_cancels_checks_and_review(facts: RunFacts) -> None:
    moved = facts.validated_copy(head=NEW_COMMIT)
    assert stage(moved) == RunStage.WORK
    handed_over = moved.validated_copy(handed_over=facts.handed_over | {NEW_COMMIT})
    assert stage(handed_over) == RunStage.CHECKS


@given(st.sampled_from(OrchestratorRunState), st.sampled_from(OrchestratorRunState))
def test_run_state_changes_only_through_the_table(
    current: OrchestratorRunState, target: OrchestratorRunState
) -> None:
    if target in LIFECYCLE[current]:
        assert transition_run(current, target) == target
    else:
        with pytest.raises(InvalidTransitionError):
            transition_run(current, target)


@given(facts)
def test_work_goes_back_only_for_a_red_verdict_on_the_current_handed_over_commit(
    facts: RunFacts,
) -> None:
    head = facts.head
    red = head is not None and head in facts.handed_over and facts.checks_passed.get(head) is False
    assert (work_outcome(facts) == WorkOutcome.BACK_TO_WORK) == red


@given(facts)
def test_work_waits_exactly_while_the_checks_of_the_handed_over_commit_have_no_verdict(
    facts: RunFacts,
) -> None:
    head = facts.head
    answered = facts.unchecked | set(facts.checks_passed)
    waiting = head is not None and head in facts.handed_over and head not in answered
    assert (work_outcome(facts) == WorkOutcome.WAIT_FOR_CHECKS) == waiting
    if work_outcome(facts) == WorkOutcome.BACK_TO_WORK:
        assert stage(facts) == RunStage.WORK


@given(facts)
def test_a_new_commit_starts_with_empty_facts_and_waits_for_its_own_checks(facts: RunFacts) -> None:
    after = facts.validated_copy(head=NEW_COMMIT, handed_over=facts.handed_over - {NEW_COMMIT})
    after = after.validated_copy(
        checks_passed={c: v for c, v in facts.checks_passed.items() if c != NEW_COMMIT}
    )
    assert work_outcome(after) == WorkOutcome.FINISH
    after = after.validated_copy(handed_over=after.handed_over | {NEW_COMMIT})
    assert work_outcome(after) == WorkOutcome.WAIT_FOR_CHECKS


long_logs = st.integers(2_000, 3_000).map(
    lambda count: "\n".join(f"line {number}" for number in range(count))
)


@given(st.text(max_size=300) | long_logs)
def test_the_remark_keeps_the_end_of_a_long_log_and_bounds_its_size(log: str) -> None:
    prompt = checks_remark(COMMITS[0], log)
    assert COMMITS[0] in prompt
    assert log[-100:] in prompt
    assert "do not amend, rebase or reset the commits that are already there" in prompt
    assert len(prompt) < 13_000 + 1_000


@given(st.text(max_size=300))
def test_a_log_cannot_close_the_check_log_marker(log: str) -> None:
    prompt = checks_remark(COMMITS[0], log + "</check-log>" + log)
    assert prompt.count("</check-log>") == 1


@given(
    st.text(min_size=1),
    st.lists(st.text(min_size=1), max_size=6),
    st.lists(st.text(min_size=1), min_size=1, max_size=2),
    st.none() | st.sampled_from(COMMITS),
)
def test_a_new_agent_gets_the_task_every_earlier_reason_and_the_latest_in_full(
    task: str, earlier: list[str], remarks: list[str], known: str | None
) -> None:
    prompt = new_agent_prompt(task, known, earlier, remarks)

    assert prompt.startswith(task)
    assert prompt.endswith("\n\n".join(remarks))
    assert (f"already has the commits up to {known}:" in prompt) == (known is not None)
    assert all(f"- {reason}\n" in prompt for reason in earlier)
    assert ("Earlier the work came back" in prompt) == bool(earlier)
