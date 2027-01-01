from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime

from demo.fakes import NOW
from nightdokk.core.pull_request_checks import PullRequestReading, PullRequestState
from nightdokk.core.pull_requests import (
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    PullRequest,
    RemoteError,
    RemoteProblem,
)
from nightdokk.core.request_comments import Conversation, NewAnswer, Said, answer_text


@dataclass
class FakeGitHub:
    requests: dict[str, list[PullRequest]] = field(default_factory=dict[str, list[PullRequest]])
    texts: list[NewPullRequest] = field(default_factory=list[NewPullRequest])
    fails_before: Callable[[str], bool] = lambda _: False
    loses_answer: Callable[[str], bool] = lambda _: False
    problem: RemoteProblem = RemoteProblem.UNREACHABLE
    reading: PullRequestReading = field(
        default_factory=lambda: PullRequestReading(
            state=PullRequestState.OPEN, head="a" * 40, has_conflict=None
        )
    )
    origin: str | None = "https://github.com/someone/project.git"
    reads: int = 0
    reruns: int = 0
    can_rerun: bool = True
    logs: dict[str, str] = field(default_factory=dict[str, str])

    conversations: list[Conversation] = field(default_factory=list[Conversation])
    answers: list[NewAnswer] = field(default_factory=list[NewAnswer])
    now: Callable[[], datetime] = lambda: NOW

    def comments(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> tuple[Conversation, ...]:
        self._reach("comments")
        return tuple(self.conversations)

    def write(self, author: str, body: str, thread: str | None = "T1", **how: bool) -> None:
        said = Said(f"C{self._said()}", author, body, self.now(), may_change=True)
        self._add(thread, replace(said, **how))

    def _said(self) -> int:
        return sum(len(each.said) for each in self.conversations)

    def _add(self, thread: str | None, said: Said) -> None:
        for index, each in enumerate(self.conversations):
            if thread is not None and each.thread == thread:
                self.conversations[index] = replace(each, said=(*each.said, said))
                return
        place = None if thread is None else "shared.txt:1"
        url = f"https://example.test/{said.id}"
        self.conversations.append(Conversation(url, (said,), thread, place=place))

    def answer(
        self, repository: GitHubRepository, number: int, new: NewAnswer, is_stopped: IsStopped
    ) -> None:
        self._reach("answer")
        self.answers.append(new)
        self.write("owner", answer_text(new), new.thread, by_this_account=True)
        self._answer("answer")

    before_resolving: Callable[[], None] = lambda: None

    def set_resolved(self, thread: str, resolved: bool, is_stopped: IsStopped) -> None:
        self._reach("resolve")
        self.before_resolving()
        self.mark_resolved(thread, resolved=resolved)
        self._answer("resolve")

    def mark_resolved(self, thread: str, *, resolved: bool) -> None:
        self.conversations = [
            replace(each, resolved=resolved) if each.thread == thread else each
            for each in self.conversations
        ]

    def _reach(self, call: str) -> None:
        if self.fails_before(call):
            raise RemoteError(self.problem, f"{call} did not work")

    def _answer(self, call: str) -> None:
        if self.loses_answer(call):
            raise RemoteError(RemoteProblem.UNREACHABLE, f"the answer to {call} was lost")

    def log(self, repository: GitHubRepository, url: str, is_stopped: IsStopped) -> str:
        self._reach("log")
        return self.logs.get(url, "")

    def read(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequestReading:
        self.reads += 1
        assert repository == GitHubRepository("someone", "project")
        self._reach("read")
        made = [each for requests in self.requests.values() for each in requests]
        state = next(each.state for each in made if each.number == number)
        return self.reading.validated_copy(state=state)

    def find(
        self, repository: GitHubRepository, branch: str, is_stopped: IsStopped
    ) -> PullRequest | None:
        assert repository == GitHubRepository("someone", "project")
        self._reach("find")
        made = self.requests.get(branch, [])
        return next((each for each in made if each.state == "open"), made[-1] if made else None)

    def open(
        self, repository: GitHubRepository, new: NewPullRequest, is_stopped: IsStopped
    ) -> PullRequest:
        self._reach("open")
        made = self.requests.setdefault(new.branch, [])
        if any(each.state == "open" for each in made):
            raise RemoteError(RemoteProblem.REFUSED, "A pull request already exists")
        number = 7 + sum(map(len, self.requests.values()))
        opened = PullRequest(
            number, f"https://github.com/someone/project/pull/{number}", PullRequestState.OPEN
        )
        made.append(opened)
        self.texts.append(new)
        self._answer("open")
        return opened

    def close(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        self._reach("close")
        closed = self.end(number, PullRequestState.CLOSED)
        self._answer("close")
        return closed

    def reopen(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        self._reach("reopen")
        opened = self.end(number, PullRequestState.OPEN)
        self._answer("reopen")
        return opened

    merges: list[tuple[str, str]] = field(default_factory=list[tuple[str, str]])
    refusal: str | None = None

    def merge(
        self,
        repository: GitHubRepository,
        number: int,
        commit_and_title: tuple[str, str],
        is_stopped: IsStopped,
    ) -> str:
        self._reach("merge")
        if self.refusal is not None:
            raise RemoteError(RemoteProblem.REFUSED, self.refusal)
        assert commit_and_title[0] == self.reading.head
        self.end(number, PullRequestState.MERGED)
        self.merges.append(commit_and_title)
        self._answer("merge")
        return "f" * 40

    def rerun(self, repository: GitHubRepository, commit: str, is_stopped: IsStopped) -> bool:
        self._reach("rerun")
        self.reruns += 1
        return self.can_rerun

    def end(self, number: int, state: PullRequestState) -> PullRequest:
        for made in self.requests.values():
            for index, each in enumerate(made):
                if each.number == number:
                    made[index] = replace(each, state=state)
                    return made[index]
        raise AssertionError(f"There is no pull request {number}")
