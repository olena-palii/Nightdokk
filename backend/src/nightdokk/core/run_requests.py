from enum import StrEnum
from typing import Literal

from pydantic import AwareDatetime

from nightdokk.core.models import CommitSha, DomainModel, OrchestratorRunState
from nightdokk.core.pull_request_checks import (
    WITHOUT_ANSWER,
    Judgement,
    PullRequestState,
    Verdict,
)
from nightdokk.core.pull_requests import RemoteProblem
from nightdokk.core.run_stages import RunFacts


class RequestQuestion(StrEnum):
    BROKEN = "broken"
    NO_CHECKS = "no_checks"
    SILENT = "silent"
    OTHER_HEAD = "other_head"
    SIGNED_OUT = "signed_out"
    NO_RIGHT = "no_right"
    REFUSED = "refused"
    BRANCH_MOVED = "branch_moved"
    NO_GITHUB = "no_github"
    ELSEWHERE = "elsewhere"


class RequestMerge(DomainModel):
    state: Literal["wanted", "sending", "refused", "merged"]
    message: str | None = None


class RunPullRequest(DomainModel):
    commit: CommitSha | None = None
    number: int | None = None
    url: str | None = None
    state: PullRequestState | None = None
    judgement: Judgement | None = None
    read_at: AwareDatetime | None = None
    problem: RemoteProblem | None = None
    message: str | None = None
    question: RequestQuestion | None = None
    merge: RequestMerge | None = None


_GOES_ON = (OrchestratorRunState.RUNNING, OrchestratorRunState.WAITING_INPUT)
_WAITS_BY_ITSELF = (RemoteProblem.UNREACHABLE, RemoteProblem.LOCAL_GIT)


def request_question(
    request: RunPullRequest, facts: RunFacts, run: OrchestratorRunState
) -> RequestQuestion | None:
    if run not in _GOES_ON:
        return None
    if request.problem is not None and request.problem not in _WAITS_BY_ITSELF:
        return RequestQuestion(request.problem)
    if request.judgement is None or request.commit != facts.head:
        return None
    verdict = request.judgement.verdict
    if verdict == Verdict.OTHER_HEAD:
        return RequestQuestion.OTHER_HEAD
    settled = request.commit in facts.unchecked or request.commit in facts.checks_passed
    return None if settled or verdict not in WITHOUT_ANSWER else RequestQuestion(verdict)
