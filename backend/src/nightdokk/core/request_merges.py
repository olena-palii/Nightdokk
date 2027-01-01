from datetime import timedelta
from enum import StrEnum

from nightdokk.core.models import CommitSha
from nightdokk.core.pull_request_checks import (
    WITHOUT_ANSWER,
    CheckOutcome,
    PullRequestReading,
    Verdict,
    judge,
)


class MergeStep(StrEnum):
    MERGE = "merge"
    WAIT = "wait"
    LOOK_AGAIN = "look_again"


def why_not_merged(reading: PullRequestReading, commit: CommitSha) -> str | None:
    if reading.has_conflict:
        return None
    if reading.head != commit:
        return "The branch on GitHub has another commit than the one you approved"
    failed = sorted({each.name for each in reading.checks if each.outcome == CheckOutcome.FAILED})
    if failed:
        return f"These checks failed: {', '.join(failed)}"
    return "Its checks give no answer. Check again, or continue without them"


def merge_step(
    reading: PullRequestReading, commit: CommitSha, waited: timedelta, *, without_checks: bool
) -> MergeStep:
    if reading.head != commit:
        return MergeStep.LOOK_AGAIN
    if any(check.outcome == CheckOutcome.FAILED for check in reading.checks):
        return MergeStep.LOOK_AGAIN
    judgement = judge(reading, commit, waited)
    if judgement.verdict == Verdict.WAITING:
        return MergeStep.WAIT
    has_answer = without_checks and judgement.verdict in WITHOUT_ANSWER
    if reading.has_conflict or not (judgement.verdict == Verdict.PASSED or has_answer):
        return MergeStep.LOOK_AGAIN
    return MergeStep.WAIT if reading.has_conflict is None else MergeStep.MERGE
