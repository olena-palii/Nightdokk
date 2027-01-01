from collections.abc import Callable
from dataclasses import dataclass, field, replace

from nightdokk.core.pull_requests import (
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    PullRequest,
    PullRequestState,
    RemoteError,
    RemoteProblem,
)


@dataclass
class FakeGitHub:
    requests: dict[str, list[PullRequest]] = field(default_factory=dict[str, list[PullRequest]])
    texts: list[NewPullRequest] = field(default_factory=list[NewPullRequest])
    fails_before: Callable[[str], bool] = lambda _: False
    loses_answer: Callable[[str], bool] = lambda _: False
    problem: RemoteProblem = RemoteProblem.UNREACHABLE

    def _reach(self, call: str) -> None:
        if self.fails_before(call):
            raise RemoteError(self.problem, f"{call} did not work")

    def _answer(self, call: str) -> None:
        if self.loses_answer(call):
            raise RemoteError(RemoteProblem.UNREACHABLE, f"the answer to {call} was lost")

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
        opened = PullRequest(number, f"https://example.test/{number}", PullRequestState.OPEN)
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

    def end(self, number: int, state: PullRequestState) -> PullRequest:
        for made in self.requests.values():
            for index, each in enumerate(made):
                if each.number == number:
                    made[index] = replace(each, state=state)
                    return made[index]
        raise AssertionError(f"There is no pull request {number}")
