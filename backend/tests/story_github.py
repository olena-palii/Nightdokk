import subprocess
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime
from pathlib import Path

from nightdokk.adapters.project_copies import GitProjectCopies
from nightdokk.adapters.push import GitPush
from nightdokk.core.pull_request_checks import (
    CheckOutcome,
    CheckResult,
    PullRequestReading,
    PullRequestState,
)
from nightdokk.core.pull_requests import (
    BaseCopy,
    BranchPush,
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    ProjectCopy,
    PullRequest,
    RemoteError,
    RemoteProblem,
    Remotes,
)
from nightdokk.core.request_comments import Conversation, NewAnswer, Said, answer_text
from story_requests import StoryRequests
from support import GIT

REPOSITORY = GitHubRepository("someone", "project")
_PAGE = "https://github.com/someone/project"
_MERGE_COMMIT = "f" * 40
_OWNER = ("-c", "user.name=Owner", "-c", "user.email=owner@example.com")


def _git(folder: Path, *args: str) -> str:
    command = (GIT, "-C", str(folder), *_OWNER, *args)
    return subprocess.run(command, check=True, capture_output=True, text=True).stdout.strip()


def _require_project(repository: GitHubRepository) -> None:
    if repository != REPOSITORY:
        raise AssertionError(f"{repository.url} is not the project of the story")


@dataclass
class StoryRequest:
    number: int
    new: NewPullRequest
    state: PullRequestState = PullRequestState.OPEN
    merged_as: str | None = None
    checks: dict[str, CheckOutcome] = field(default_factory=dict[str, CheckOutcome])
    checked: str | None = None
    logs: dict[str, str] = field(default_factory=dict[str, str])
    has_conflict: bool | None = None
    can_rerun: bool = True
    conversations: list[Conversation] = field(default_factory=list[Conversation])

    @property
    def shown(self) -> PullRequest:
        return PullRequest(self.number, f"{_PAGE}/pull/{self.number}", self.state)


class StoryGitHub:
    def __init__(
        self, folder: Path, home: Path, requests: StoryRequests, now: Callable[[], datetime]
    ) -> None:
        self._bare = folder / "github.git"
        self._home = home
        self._projects = folder / "projects"
        self._requests = requests
        self._push = GitPush(Path(GIT))
        self._copies = GitProjectCopies(Path(GIT))
        self._made: list[StoryRequest] = []
        self._tips: dict[str, str] = {}
        self._said = 0
        self._is_origin = False
        self._owners_refs: set[str] | None = None
        self._now = now

    def remotes(self) -> Remotes:
        return Remotes(self, self, self, self._remote_url, self._projects)

    def _remote_url(self, folder: Path) -> str | None:
        return None if folder == self._home and not self._is_origin else REPOSITORY.url

    def set_origin(self, *, is_github: bool) -> None:
        self._is_origin = is_github
        if is_github and not self._bare.exists():
            _git(self._home, "clone", "--quiet", "--bare", str(self._home), str(self._bare))
            _git(self._home, "commit", "--allow-empty", "-m", "Unfinished work of the owner")
            self._owners_refs = self._refs_of_owner()

    def require_untouched_owner(self) -> None:
        if self._owners_refs not in (None, self._refs_of_owner()):
            raise ValueError("The repository of the owner changed")

    def _refs_of_owner(self) -> set[str]:
        refs = _git(self._home, "for-each-ref", "--format=%(objectname) %(refname)").splitlines()
        return {ref for ref in refs if ref.split()[1] not in self._requests.owners_branches}

    def move_main_on(self, subject: str) -> None:
        commit = _git(self._bare, "commit-tree", "-p", "main", "-m", subject, "main^{tree}")
        _git(self._bare, "update-ref", "refs/heads/main", commit)

    def request(self, number: int) -> StoryRequest:
        found = next((each for each in self._made if each.number == number), None)
        if found is None:
            raise ValueError(f"There is no pull request {number}")
        return found

    def _tip(self, branch: str) -> str:
        return self._tips[branch]

    def report_checks(self, number: int, checks: dict[str, CheckOutcome]) -> None:
        request = self.request(number)
        request.checks, request.checked = checks, self._tip(request.new.branch)
        request.has_conflict = bool(request.has_conflict)

    def comment(self, number: int, body: str, thread: str | None, **how: bool) -> None:
        author = "owner" if how.get("may_change", True) else "stranger"
        self._add(self.request(number), thread, author, body, **{"may_change": True, **how})

    def _add(
        self, request: StoryRequest, thread: str | None, author: str, body: str, **how: bool
    ) -> None:
        self._said += 1
        said = Said(f"C{self._said}", author, body, self._now(), **how)
        for index, each in enumerate(request.conversations):
            if thread is not None and each.thread == thread:
                request.conversations[index] = replace(each, said=(*each.said, said))
                return
        place = None if thread is None else "shared.txt:1"
        url = f"{_PAGE}/pull/{request.number}#{said.id}"
        request.conversations.append(Conversation(url, (said,), thread, place=place))

    def _mark_resolved(self, thread: str, *, resolved: bool) -> None:
        for request in self._made:
            request.conversations = [
                replace(each, resolved=resolved) if each.thread == thread else each
                for each in request.conversations
            ]

    def change_thread(self, number: int, thread: str, state: str) -> None:
        request = self.request(number)
        if all(each.thread != thread for each in request.conversations):
            raise ValueError(f"There is no thread {thread}")
        if state == "deleted":
            request.conversations = [e for e in request.conversations if e.thread != thread]
        else:
            self._mark_resolved(thread, resolved=state == "resolved")

    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
        about = {"project": copy.folder.name, "base": copy.base, "url": copy.url}
        with self._requests.on_github("refresh_copy", about):
            self._copies.refresh(replace(copy, url=str(self._bare)), is_stopped)

    def newest_base(self, copy: BaseCopy, target: Path) -> bool:
        is_new = self._copies.newest_base(copy, target)
        if is_new:
            commit, ref = _git(self._bare, "bundle", "list-heads", str(target)).split()
            subject = _git(self._bare, "log", "-1", "--format=%s", commit)
            about = {"name": target.name, "ref": ref, "subject": subject}
            self._requests.sent.append({"newest_base": about})
        return is_new

    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool:
        about = {"url": push.url, "branch": push.branch, "commit": push.commit}
        with self._requests.on_github("push", about):
            is_pushed = self._push.push(replace(push, url=str(self._bare)), is_stopped)
            self._tips[push.branch] = _git(self._bare, "rev-parse", f"refs/heads/{push.branch}")
            return is_pushed

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        return self._push.new_subjects(folder, commit)

    def has_work(self, folder: Path, commit: str, base: str) -> bool:
        return self._push.has_work(folder, commit, base)

    def read(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequestReading:
        _require_project(repository)
        with self._requests.on_github("read"):
            request = self.request(number)
            head = self._tip(request.new.branch)
            checks = request.checks if request.checked == head else {}
            return PullRequestReading(
                state=request.state,
                head=head,
                has_conflict=request.has_conflict,
                checks=tuple(
                    CheckResult(name=name, outcome=outcome, url=f"{_PAGE}/job/{name}")
                    for name, outcome in checks.items()
                ),
                title=request.new.title,
                merged_as=request.merged_as,
            )

    def log(self, repository: GitHubRepository, url: str, is_stopped: IsStopped) -> str:
        _require_project(repository)
        with self._requests.on_github("log"):
            name = url.removeprefix(f"{_PAGE}/job/")
            found = [each.logs[name] for each in self._made if name in each.logs]
            return found[-1] if found else ""

    def find(
        self, repository: GitHubRepository, branch: str, is_stopped: IsStopped
    ) -> PullRequest | None:
        _require_project(repository)
        with self._requests.on_github("find"):
            made = [each.shown for each in self._made if each.new.branch == branch]
            return next((each for each in made if each.state == "open"), made[-1] if made else None)

    def open(
        self, repository: GitHubRepository, new: NewPullRequest, is_stopped: IsStopped
    ) -> PullRequest:
        _require_project(repository)
        about = {"branch": new.branch, "base": new.base, "title": new.title, "body": new.body}
        with self._requests.on_github("open", about):
            if any(each.new.branch == new.branch and each.state == "open" for each in self._made):
                raise RemoteError(RemoteProblem.REFUSED, "A pull request already exists")
            self._made.append(StoryRequest(7 + len(self._made), new))
            return self._made[-1].shown

    def _change(
        self, name: str, repository: GitHubRepository, number: int, state: PullRequestState
    ) -> PullRequest:
        _require_project(repository)
        with self._requests.on_github(name, number):
            request = self.request(number)
            if request.state != PullRequestState.MERGED:
                request.state = state
            return request.shown

    def close(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        return self._change("close", repository, number, PullRequestState.CLOSED)

    def reopen(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        return self._change("reopen", repository, number, PullRequestState.OPEN)

    def merge(
        self,
        repository: GitHubRepository,
        number: int,
        commit_and_title: tuple[str, str],
        is_stopped: IsStopped,
    ) -> str:
        _require_project(repository)
        commit, title = commit_and_title
        with self._requests.on_github(
            "merge", {"number": number, "commit": commit, "title": title}
        ):
            request = self.request(number)
            if request.state != "open" or commit != self._tip(request.new.branch):
                raise RemoteError(RemoteProblem.REFUSED, "GitHub merges only the newest commit")
            request.state, request.merged_as = PullRequestState.MERGED, _MERGE_COMMIT
            return _MERGE_COMMIT

    def rerun(self, repository: GitHubRepository, commit: str, is_stopped: IsStopped) -> bool:
        _require_project(repository)
        with self._requests.on_github("rerun", commit):
            return any(
                each.can_rerun for each in self._made if self._tip(each.new.branch) == commit
            )

    def comments(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> tuple[Conversation, ...]:
        _require_project(repository)
        with self._requests.on_github("comments"):
            return tuple(self.request(number).conversations)

    def answer(
        self, repository: GitHubRepository, number: int, new: NewAnswer, is_stopped: IsStopped
    ) -> None:
        _require_project(repository)
        about = {"comment": new.comment, "thread": new.thread, "url": new.url, "text": new.text}
        with self._requests.on_github("answer", about):
            how = {"may_change": True, "by_this_account": True}
            self._add(self.request(number), new.thread, "owner", answer_text(new), **how)

    def set_resolved(self, thread: str, resolved: bool, is_stopped: IsStopped) -> None:
        with self._requests.on_github("resolve", {"thread": thread, "resolved": resolved}):
            self._mark_resolved(thread, resolved=resolved)
