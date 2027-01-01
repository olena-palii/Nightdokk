from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

ENDED = frozenset({"closed", "merged"})


class Protection(StrEnum):
    LOOKS_FIRST = "it looks for the pull request of the branch before it opens one"
    SEES_CLOSED = "a closed or merged pull request counts as the one of the run"
    ONLY_OWN = "a pull request from a copy of the project by someone else does not count"
    NEVER_FORCES = "a push never replaces a commit that the new one does not contain"
    CLOSES_AFTER_CANCEL = "a cancelled run is looked at until its pull request is closed"
    TRIES_AGAIN = "what failed is tried again"


class State(NamedTuple):
    run: str = "working"
    wanted: int = 0
    step: str = "idle"
    found: str = "none"
    saved: str = "none"
    saved_commit: int = 0
    settled: bool = False
    stuck: bool = False
    branch: int = 0
    branch_is_foreign: bool = False
    foreign_was_lost: bool = False
    pull_request: str = "none"
    opened: int = 0
    stranger: bool = False
    gave_up: bool = False
    failures: int = 0
    restarts: int = 0
    owner_acts: int = 1


class Step(NamedTuple):
    label: str
    state: State


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._run(s)
        yield from self._owner(s)
        yield from self.by_itself(s)
        if s.restarts:
            restarted = s._replace(step="idle", found="none", restarts=s.restarts - 1)
            yield Step("Nightdokk restarts", restarted)

    def _run(self, s: State) -> Iterator[Step]:
        if s.run == "working" and s.wanted < 2:
            handed = s._replace(run="waiting", wanted=s.wanted + 1)
            yield Step("the agent hands over a commit", handed)
        if s.run == "waiting" and s.saved_commit == s.wanted and s.wanted < 2:
            yield Step("a check fails, and the run goes back", s._replace(run="working"))

    def by_itself(self, s: State) -> Iterator[Step]:
        if s.run == "waiting" and s.saved in ENDED:
            over = "cancelled" if s.saved == "closed" else "completed"
            yield Step("the run follows its pull request", s._replace(run=over))
        yield from self._publisher(s)

    def _owner(self, s: State) -> Iterator[Step]:
        if s.run in {"working", "waiting"} and s.wanted:
            yield Step("you cancel the run", s._replace(run="cancelled"))
        if not s.owner_acts:
            return
        done = s._replace(owner_acts=0)
        if s.pull_request == "open":
            yield Step("you close the pull request", done._replace(pull_request="closed"))
            yield Step("you merge the pull request", done._replace(pull_request="merged"))
        if s.branch and not s.branch_is_foreign:
            yield Step("you push a commit of yours", done._replace(branch_is_foreign=True))
        yield Step("a stranger uses the same branch name", done._replace(stranger=True))

    def _has_work(self, s: State) -> bool:
        if s.gave_up or s.settled or s.saved in ENDED:
            return False
        if s.run == "cancelled":
            return self.has(Protection.CLOSES_AFTER_CANCEL)
        return s.run == "waiting" and s.saved_commit != s.wanted

    def _failed(self, s: State) -> State:
        gave_up = not self.has(Protection.TRIES_AGAIN)
        return s._replace(step="idle", found="none", failures=s.failures - 1, gave_up=gave_up)

    def _publisher(self, s: State) -> Iterator[Step]:
        blocked = s.stuck and s.run != "cancelled"
        if s.step == "idle" and self._has_work(s) and not blocked:
            yield Step("the publisher takes the run", s._replace(step="look"))
        if s.step == "look":
            yield Step("it looks for the pull request", self._looked(s))
        if s.step == "push":
            yield from self._push(s)
        if s.step == "open":
            opened = self._opened(s)
            yield Step("it opens the pull request", opened._replace(step="save", found="open"))
            if s.failures:
                yield Step("it opens it, and the answer is lost", self._failed(opened))
        if s.step == "close":
            yield from self._close(s)
        if s.step == "save":
            yield Step("it saves the result", _saved(s))
        if s.step != "idle" and s.failures:
            yield Step("it fails before it did anything", self._failed(s))

    def _close(self, s: State) -> Iterator[Step]:
        closed = s._replace(pull_request="closed") if s.pull_request == "open" else s
        yield Step("it closes the pull request", closed._replace(step="save", found="closed"))
        if s.failures:
            yield Step("it closes it, and the answer is lost", self._failed(closed))

    def _looked(self, s: State) -> State:
        seen = s.pull_request
        if seen in ENDED and not self.has(Protection.SEES_CLOSED):
            seen = "none"
        if seen == "none" and s.stranger and not self.has(Protection.ONLY_OWN):
            seen = "open"
        if not self.has(Protection.LOOKS_FIRST):
            seen = s.saved
        if s.run == "cancelled":
            return s._replace(step="close" if seen == "open" else "save", found=seen)
        if seen in ENDED:
            return s._replace(step="save", found=seen)
        return s._replace(step="push", found=seen)

    def _push(self, s: State) -> Iterator[Step]:
        following = "save" if s.found == "open" else "open"
        if s.branch_is_foreign and self.has(Protection.NEVER_FORCES):
            yield Step("the branch has a commit of yours", s._replace(step="idle", stuck=True))
            return
        lost = s.foreign_was_lost or s.branch_is_foreign
        pushed = s._replace(branch=s.wanted, branch_is_foreign=False, foreign_was_lost=lost)
        yield Step("it pushes the commit", pushed._replace(step=following))
        if s.failures:
            yield Step("it pushes, and the answer is lost", self._failed(pushed))

    def _opened(self, s: State) -> State:
        if s.pull_request == "open":
            return s
        return s._replace(pull_request="open", opened=s.opened + 1)


def _saved(s: State) -> State:
    saved = s._replace(step="idle", saved=s.found, found="none")
    if s.found == "open":
        return saved._replace(saved_commit=s.wanted)
    return saved._replace(settled=s.found == "none")


def broken_guarantees(s: State) -> Iterator[str]:
    if s.opened > 1:
        yield "a run opened two pull requests"
    if s.foreign_was_lost:
        yield "a commit of the owner was replaced"


def broken_when_nothing_moves(s: State) -> Iterator[str]:
    if s.run == "cancelled" and s.pull_request == "open":
        yield "the pull request of a cancelled run stays open"
    shown = s.pull_request != "none" and s.branch == s.wanted
    if s.run == "waiting" and not s.stuck and not shown:
        yield "a run waits for ever for its pull request"


class Explored(NamedTuple):
    states: int
    broken: dict[str, tuple[str, ...]]


def explore(model: Model, start: State) -> Explored:
    paths: dict[State, tuple[str, ...]] = {start: ()}
    waiting, broken = deque([start]), dict[str, tuple[str, ...]]()
    while waiting:
        state = waiting.popleft()
        found = list(broken_guarantees(state))
        if not list(model.by_itself(state)):
            found.extend(broken_when_nothing_moves(state))
        for name in found:
            broken.setdefault(name, paths[state])
        for step in model.steps(state):
            if step.state not in paths:
                paths[step.state] = (*paths[state], step.label)
                waiting.append(step.state)
    return Explored(len(paths), broken)
