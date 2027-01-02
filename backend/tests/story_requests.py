from collections.abc import Generator
from contextlib import contextmanager
from typing import Literal

from nightdokk.core.pull_requests import RemoteError, RemoteProblem
from story_turns import StoryTurns

type PodmanTrouble = Literal["refused", "no answer"]
type GitHubTrouble = Literal["refused", "no answer", "signed out", "unreachable"]

_PROBLEMS: dict[str, tuple[RemoteProblem, str]] = {
    "refused": (RemoteProblem.REFUSED, "GitHub refused"),
    "signed out": (RemoteProblem.SIGNED_OUT, "GitHub knows no account"),
    "unreachable": (RemoteProblem.UNREACHABLE, "GitHub does not answer"),
}


class StoryRequests:
    def __init__(self, turns: StoryTurns) -> None:
        self.turns = turns
        self.sent: list[dict[str, object]] = []
        self.held: set[str] = set()
        self.troubles: dict[str, GitHubTrouble] = {}
        self.owners_branches: set[str] = set()

    def arrive(self, name: str, about: object) -> None:
        self.turns.pause("ask")
        if about is not None:
            self.sent.append({name: about})
        self.turns.pause(name, lambda: name not in self.held)

    @contextmanager
    def on_github(self, name: str, about: object = None) -> Generator[None]:
        self.arrive(name, about)
        trouble = self.troubles.pop(name, None)
        if trouble in _PROBLEMS:
            problem, message = _PROBLEMS[trouble]
            raise RemoteError(problem, f"{message}: {name}")
        yield
        if trouble is not None:
            raise RemoteError(RemoteProblem.UNREACHABLE, f"The answer of GitHub was lost: {name}")
