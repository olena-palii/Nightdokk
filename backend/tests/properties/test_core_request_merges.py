from datetime import timedelta

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.pull_request_checks import (
    CheckOutcome,
    CheckResult,
    PullRequestReading,
    PullRequestState,
)
from nightdokk.core.request_merges import MergeStep, merge_step, why_not_merged

COMMIT = "a" * 40
READINGS = st.builds(
    PullRequestReading,
    state=st.just(PullRequestState.OPEN),
    head=st.sampled_from([COMMIT, "b" * 40]),
    has_conflict=st.sampled_from([True, False, None]),
    checks=st.lists(
        st.builds(
            CheckResult,
            name=st.sampled_from(["tests", "lint"]),
            outcome=st.sampled_from(CheckOutcome),
        ),
        max_size=3,
    ).map(tuple),
    all_listed=st.booleans(),
    required=st.frozensets(st.sampled_from(["tests", "lint"])),
)
WAITED = st.timedeltas(timedelta(0), timedelta(hours=5))


@given(READINGS, WAITED, st.booleans())
def test_only_the_approved_commit_without_a_conflict_or_a_failed_check_is_merged(
    reading: PullRequestReading, waited: timedelta, without_checks: bool
) -> None:
    step = merge_step(reading, COMMIT, waited, without_checks=without_checks)

    if step == MergeStep.MERGE:
        assert reading.head == COMMIT
        assert reading.has_conflict is False
        outcomes = {check.outcome for check in reading.checks}
        assert without_checks or outcomes == {CheckOutcome.PASSED}
        assert CheckOutcome.FAILED not in outcomes


@given(READINGS, st.booleans())
def test_an_approval_does_not_wait_for_ever_for_checks(
    reading: PullRequestReading, without_checks: bool
) -> None:
    known = reading.validated_copy(has_conflict=False)

    step = merge_step(known, COMMIT, timedelta(hours=2), without_checks=without_checks)

    assert step != MergeStep.WAIT


@given(READINGS, WAITED, st.booleans())
def test_an_approval_that_ends_says_why_unless_there_is_a_conflict(
    reading: PullRequestReading, waited: timedelta, without_checks: bool
) -> None:
    if merge_step(reading, COMMIT, waited, without_checks=without_checks) == MergeStep.LOOK_AGAIN:
        assert (why_not_merged(reading, COMMIT) is None) == (reading.has_conflict is True)
