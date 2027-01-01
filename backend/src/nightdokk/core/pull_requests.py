import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Protocol

from nightdokk.core.pull_request_checks import PullRequestReading, PullRequestState
from nightdokk.core.request_comments import Conversation, NewAnswer

type IsStopped = Callable[[], bool]

_GITHUB_REMOTE = re.compile(
    r"^(?:https://(?:[^@/]+@)?github\.com/|git@github\.com:|ssh://git@github\.com/)"
    r"([A-Za-z0-9-]+)/([A-Za-z0-9._-]+?)(?:\.git)?/?$"
)


class RemoteProblem(StrEnum):
    UNREACHABLE = "unreachable"
    SIGNED_OUT = "signed_out"
    NO_RIGHT = "no_right"
    REFUSED = "refused"
    BRANCH_MOVED = "branch_moved"
    NO_GITHUB = "no_github"
    LOCAL_GIT = "local_git"
    ELSEWHERE = "elsewhere"


class RemoteError(RuntimeError):
    def __init__(self, problem: RemoteProblem, message: str) -> None:
        super().__init__(message)
        self.problem = problem


@dataclass(frozen=True)
class GitHubRepository:
    owner: str
    name: str

    @property
    def url(self) -> str:
        return f"https://github.com/{self.owner}/{self.name}.git"


@dataclass(frozen=True)
class PullRequest:
    number: int
    url: str
    state: PullRequestState


@dataclass(frozen=True)
class NewPullRequest:
    branch: str
    base: str
    title: str
    body: str


class GitHubPort(Protocol):
    def read(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequestReading: ...

    def merge(
        self,
        repository: GitHubRepository,
        number: int,
        commit_and_title: tuple[str, str],
        is_stopped: IsStopped,
    ) -> str: ...

    def log(self, repository: GitHubRepository, url: str, is_stopped: IsStopped) -> str: ...

    def find(
        self, repository: GitHubRepository, branch: str, is_stopped: IsStopped
    ) -> PullRequest | None: ...

    def open(
        self, repository: GitHubRepository, new: NewPullRequest, is_stopped: IsStopped
    ) -> PullRequest: ...

    def close(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest: ...

    def reopen(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest: ...

    def rerun(self, repository: GitHubRepository, commit: str, is_stopped: IsStopped) -> bool: ...

    def comments(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> tuple[Conversation, ...]: ...

    def answer(
        self, repository: GitHubRepository, number: int, new: NewAnswer, is_stopped: IsStopped
    ) -> None: ...

    def set_resolved(self, thread: str, resolved: bool, is_stopped: IsStopped) -> None: ...


@dataclass(frozen=True)
class BranchPush:
    folder: Path
    url: str
    branch: str
    commit: str


@dataclass(frozen=True)
class ProjectCopy:
    folder: Path
    url: str
    base: str


@dataclass(frozen=True)
class BaseCopy:
    folder: Path
    base: str
    known: str


class CopyPort(Protocol):
    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None: ...

    def newest_base(self, copy: BaseCopy, target: Path) -> None: ...


class PushPort(Protocol):
    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool: ...

    def new_subjects(self, folder: Path, commit: str) -> list[str]: ...

    def has_work(self, folder: Path, commit: str, base: str) -> bool: ...


@dataclass(frozen=True)
class Remotes:
    github: GitHubPort
    git: PushPort
    copies: CopyPort
    remote_url: Callable[[Path], str | None]
    projects: Path

    def repository(self, folder: Path) -> GitHubRepository:
        remote = github_repository(self.remote_url(folder))
        if remote is None:
            raise RemoteError(RemoteProblem.NO_GITHUB, "The project has no address on GitHub")
        return remote


def repository_of(pull_request_url: str) -> GitHubRepository:
    found = github_repository(pull_request_url.rpartition("/pull/")[0])
    if found is None:
        raise RemoteError(RemoteProblem.NO_GITHUB, f"{pull_request_url} is not on GitHub")
    return found


def github_repository(remote: str | None) -> GitHubRepository | None:
    found = _GITHUB_REMOTE.match(remote or "")
    return GitHubRepository(found.group(1), found.group(2)) if found else None


_CONVENTIONAL = re.compile(
    r"^(feat|fix|perf|refactor|docs|test|build|ci|chore|revert)(\([a-z0-9-]+\))?!?: \S"
)
_TITLE_CHARS = 100
_SHOWN_SUBJECTS = 7
_SUBJECT_CHARS = 120


def _cut(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def title_from(subjects: Sequence[str]) -> str:
    fitting = next((subject for subject in subjects if _CONVENTIONAL.match(subject)), None)
    first = subjects[0] if subjects else "update the project"
    return _cut(fitting or f"chore: {first}", _TITLE_CHARS)


def body_from(subjects: Sequence[str]) -> str:
    shown = [f"- {_cut(subject, _SUBJECT_CHARS)}" for subject in subjects[:_SHOWN_SUBJECTS]]
    hidden = len(subjects) - len(shown)
    more = [f"- and {hidden} more commits"] if hidden > 0 else []
    return "\n".join(["An agent of Nightdokk made this change.", "", *shown, *more])
