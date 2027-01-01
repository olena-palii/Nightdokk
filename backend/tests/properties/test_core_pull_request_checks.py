from datetime import timedelta

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.pull_request_checks import (
    CheckOutcome,
    CheckResult,
    PullRequestReading,
    PullRequestState,
    Verdict,
    failed_log,
    judge,
)

COMMIT, OTHER = "a" * 40, "b" * 40
NAMES = st.sampled_from(["build", "lint", "tests"])
CHECKS = st.builds(CheckResult, name=NAMES, outcome=st.sampled_from(CheckOutcome))
READINGS = st.builds(
    PullRequestReading,
    state=st.sampled_from(PullRequestState),
    head=st.sampled_from([COMMIT, OTHER]),
    has_conflict=st.sampled_from([True, False, None]),
    checks=st.lists(CHECKS, max_size=4, unique_by=lambda check: check.name).map(tuple),
    all_listed=st.booleans(),
    required=st.frozensets(NAMES),
)
OPEN = READINGS.map(
    lambda reading: reading.validated_copy(
        state=PullRequestState.OPEN, head=COMMIT, has_conflict=False
    )
)
WAITED = st.timedeltas(timedelta(0), timedelta(hours=5))


@given(READINGS, WAITED)
def test_only_a_complete_green_answer_for_the_commit_passes(
    reading: PullRequestReading, waited: timedelta
) -> None:
    green = (
        reading.state == "open"
        and reading.head == COMMIT
        and reading.has_conflict is False
        and reading.all_listed
        and len(reading.checks) > 0
        and all(check.outcome == "passed" for check in reading.checks)
        and reading.required <= {check.name for check in reading.checks}
    )

    assert (judge(reading, COMMIT, waited).verdict == Verdict.PASSED) == green


@given(OPEN, WAITED)
def test_checks_are_judged_only_when_all_of_them_ended(
    reading: PullRequestReading, waited: timedelta
) -> None:
    verdict = judge(reading, COMMIT, waited).verdict

    if any(check.outcome == "pending" for check in reading.checks) or not reading.all_listed:
        has_failed = any(check.outcome == "failed" for check in reading.checks)
        late = "failed" if has_failed else "silent"
        assert verdict == (late if waited >= timedelta(hours=2) else "waiting")


@given(OPEN)
def test_nobody_waits_for_ever_for_checks(reading: PullRequestReading) -> None:
    assert judge(reading, COMMIT, timedelta(hours=2)).verdict != Verdict.WAITING


@given(READINGS, WAITED)
def test_a_pull_request_that_ended_says_so_whatever_else_is_true(
    reading: PullRequestReading, waited: timedelta
) -> None:
    ended = reading.state in ("closed", "merged")
    verdict = judge(reading, COMMIT, waited).verdict

    assert (verdict in ("closed", "merged")) == ended
    assert not ended or verdict == reading.state.value


@given(OPEN, WAITED)
def test_a_conflict_is_told_before_the_checks_end(
    reading: PullRequestReading, waited: timedelta
) -> None:
    conflicting = reading.validated_copy(has_conflict=True)

    judgement = judge(conflicting, COMMIT, waited)
    failed = judge(reading, COMMIT, timedelta(0)).verdict == Verdict.FAILED

    assert judgement.conflict
    assert judgement.verdict == (Verdict.FAILED if failed else Verdict.CONFLICT)


def test_the_failed_checks_are_named_and_win_over_broken_ones() -> None:
    reading = PullRequestReading(
        state=PullRequestState.OPEN,
        head=COMMIT,
        has_conflict=False,
        checks=(
            CheckResult(name="tests", outcome=CheckOutcome.FAILED),
            CheckResult(name="deploy", outcome=CheckOutcome.BROKEN),
            CheckResult(name="build", outcome=CheckOutcome.FAILED),
            CheckResult(name="lint", outcome=CheckOutcome.PASSED),
        ),
    )

    judgement = judge(reading, COMMIT, timedelta(0))

    assert (judgement.verdict, judgement.checks) == ("failed", ("build", "tests"))


def test_an_unexpected_commit_is_told_only_after_5_minutes() -> None:
    reading = PullRequestReading(state=PullRequestState.OPEN, head=OTHER, has_conflict=False)

    assert judge(reading, COMMIT, timedelta(minutes=4)).verdict == Verdict.WAITING
    assert judge(reading, COMMIT, timedelta(minutes=5)).verdict == Verdict.OTHER_HEAD


def test_a_project_without_checks_is_told_after_15_minutes() -> None:
    reading = PullRequestReading(state=PullRequestState.OPEN, head=COMMIT, has_conflict=False)

    assert judge(reading, COMMIT, timedelta(minutes=14)).verdict == Verdict.WAITING
    assert judge(reading, COMMIT, timedelta(minutes=15)).verdict == Verdict.NO_CHECKS


LINES = st.lists(st.sampled_from(["ok", "##[error]boom", "2027-01-01T00:00:00.1Z after"]))


@given(st.lists(LINES, min_size=1, max_size=5), st.integers(0, 4000))
def test_a_log_names_every_failed_check_and_stays_short(logs: list[list[str]], more: int) -> None:
    failed = [
        (CheckResult(name=f"check {index}", outcome=CheckOutcome.FAILED), "\n".join(lines * more))
        for index, lines in enumerate(logs)
    ]

    text = failed_log(failed)

    assert all(f"The check {check.name} failed." in text for check, _ in failed)
    assert len(text) <= 10_000 + 200 * len(failed)
    assert "2027-01-01T" not in text


def test_a_log_ends_at_its_last_error_and_keeps_what_led_to_it() -> None:
    tests = CheckResult(name="tests", outcome=CheckOutcome.FAILED, url="https://example.test/1")
    lint = CheckResult(name="lint", outcome=CheckOutcome.FAILED)
    error = "2027-01-01T10:00:01Z ##[error]it broke"
    log = f"2027-01-01T10:00:00.123Z \x1b[31mred\x1b[0m\n{error}\nclean up"

    assert failed_log([(tests, log), (lint, "")]) == (
        "The check tests failed. https://example.test/1\nred\n##[error]it broke\n\n"
        "The check lint failed. It has no page.\nIts log is not available."
    )


def test_a_failed_check_waits_until_github_knows_about_a_conflict() -> None:
    failed = CheckResult(name="tests", outcome=CheckOutcome.FAILED)
    reading = PullRequestReading(
        state=PullRequestState.OPEN, head=COMMIT, has_conflict=None, checks=(failed,)
    )

    assert judge(reading, COMMIT, timedelta(minutes=5)).verdict == Verdict.WAITING
    assert judge(reading, COMMIT, timedelta(hours=2)).verdict == Verdict.FAILED
    passed = reading.validated_copy(checks=())
    assert judge(passed, COMMIT, timedelta(hours=2)).verdict == Verdict.NO_CHECKS
    missing = passed.validated_copy(required=frozenset({"tests"}), all_listed=False)
    assert judge(missing, COMMIT, timedelta(hours=2)).verdict == Verdict.SILENT
