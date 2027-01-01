from typing import Literal

from pydantic import Field

from nightdokk.executor.fields import Commit, Count, Message, Moment


class Repository(Message):
    owner: str
    name: str


class PullRequestNumber(Message):
    repository: Repository
    number: Count


class PullRequestSearch(Message):
    repository: Repository
    branch: str


class PullRequestOrder(Message):
    repository: Repository
    branch: str
    base: str
    title: str
    body: str


class PullRequestInfo(Message):
    number: Count
    url: str
    state: Literal["open", "closed", "merged"]


class PullRequestFound(Message):
    pull_request: PullRequestInfo | None


class CheckInfo(Message):
    name: str
    outcome: Literal["passed", "failed", "broken", "pending"]
    url: str | None
    may_be_required: bool


class PullRequestChecks(Message):
    state: Literal["open", "closed", "merged"]
    head: Commit
    has_conflict: bool | None
    checks: tuple[CheckInfo, ...]
    all_listed: bool
    required: tuple[str, ...]
    title: str
    merged_as: Commit | None


class MergeOrder(PullRequestNumber):
    commit: Commit = Field(description="GitHub refuses when the branch has another one")
    title: str


class MergeAnswer(Message):
    commit: Commit


class CheckLogRequest(Message):
    repository: Repository
    url: str = Field(description="The page of the check")


class RerunOrder(Message):
    repository: Repository
    commit: Commit


class RerunAnswer(Message):
    started: bool


class Said(Message):
    id: str
    author: str
    body: str
    at: Moment
    may_change: bool
    by_this_account: bool
    is_draft: bool


class Conversation(Message):
    url: str
    said: tuple[Said, ...]
    thread: str | None
    resolved: bool
    place: str | None


class AnswerOrder(PullRequestNumber):
    comment: str
    thread: str | None
    url: str
    text: str | None = Field(description="Null when the agent gave no answer")


class ThreadOrder(Message):
    thread: str
    resolved: bool
