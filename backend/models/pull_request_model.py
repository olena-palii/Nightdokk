from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

ENDED = frozenset({"closed", "merged"})
GOES_ON = frozenset({"working", "waiting", "shown"})


class Protection(StrEnum):
    LOOKS_FIRST = "it looks for the pull request of the branch before it opens one"
    SEES_CLOSED = "a closed or merged pull request counts as the one of the run"
    ONLY_OWN = "a pull request from a copy of the project by someone else does not count"
    NEVER_FORCES = "a push never replaces a commit that the new one does not contain"
    CLOSES_AFTER_CANCEL = "a cancelled run is looked at until its pull request is closed"
    TRIES_AGAIN = "what failed is tried again"
    KNOWS_THE_COMMIT = "what the checks said counts only for the commit they ran on"
    MARKS_ITS_CLOSE = "a close that only starts the checks again is marked before it is made"
    KEEPS_A_PRESS = "what was read before you pressed Check again does not undo the press"
    KEEPS_READING = "an open pull request is read as long as its run goes on"


class Read(NamedTuple):
    commit: int
    pull_request: str
    checks: str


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
    checks: str = "none"
    passed: frozenset[int] = frozenset()
    read: Read | None = None
    verdict: str = "none"
    checked_again: bool = False
    recheck: str = "none"
    may_ask: bool = True
    press_was_lost: bool = False
    closed_by_owner: bool = False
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
            restarted = s._replace(step="idle", found="none", read=None, restarts=s.restarts - 1)
            if s.recheck in {"closed", "opened"}:
                restarted = restarted._replace(recheck="closing")
            yield Step("Nightdokk restarts", restarted)

    def _run(self, s: State) -> Iterator[Step]:
        if s.run == "working" and s.wanted < 2:
            recheck = "none" if s.recheck == "wanted" else s.recheck
            handed = s._replace(run="waiting", wanted=s.wanted + 1, recheck=recheck)
            if self.has(Protection.KNOWS_THE_COMMIT):
                handed = handed._replace(verdict="none")
            yield Step("the agent hands over a commit", handed)
        if s.run in {"waiting", "shown"} and s.verdict == "failed" and s.wanted < 2:
            yield Step("the checks failed, and the run goes back", s._replace(run="working"))
        if s.run == "shown" and s.wanted < 2:
            yield Step("the shown work no longer fits main", s._replace(run="working"))

    def by_itself(self, s: State) -> Iterator[Step]:
        if s.run in GOES_ON and s.saved in ENDED:
            over = "cancelled" if s.saved == "closed" else "completed"
            yield Step("the run follows its pull request", s._replace(run=over))
        elif s.run == "waiting" and s.saved_commit == s.wanted and s.verdict == "passed":
            yield Step("the run is shown to you", s._replace(run="shown"))
        if s.pull_request == "open" and s.checks == "none":
            passed = s.passed if s.branch_is_foreign else s.passed | {s.branch}
            yield Step("the checks pass", s._replace(checks="passed", passed=passed))
            yield Step("a check fails", s._replace(checks="failed"))
            if s.may_ask and s.run == "waiting" and s.saved_commit == s.wanted:
                again = s._replace(recheck="wanted", may_ask=False)
                yield Step("no check comes, and you press Check again", again)
        yield from self._publisher(s)
        yield from self._reader(s)

    def _reader(self, s: State) -> Iterator[Step]:
        if s.read is not None:
            yield Step("the reader saves what it read", self._judged(s, s.read))
            if s.failures:
                failed = s._replace(read=None, failures=s.failures - 1)
                yield Step("the reader fails", failed)
            return
        is_marked = s.recheck in {"closing", "closed", "opened"}
        if is_marked or (s.recheck == "wanted" and s.run in GOES_ON and s.saved == "open"):
            yield from self._starts_again(s)
            return
        is_listed = s.run in GOES_ON and s.saved == "open" and s.saved_commit == s.wanted
        if not is_listed or (s.run == "shown" and not self.has(Protection.KEEPS_READING)):
            return
        checks = "none" if s.branch_is_foreign else s.checks
        has_none_yet = s.may_ask and s.pull_request == "open" and not s.branch_is_foreign
        is_new = checks != s.verdict if checks != "none" else has_none_yet
        if s.pull_request in ENDED or is_new:
            read = Read(s.wanted, s.pull_request, checks)
            yield Step("the reader reads the pull request", s._replace(read=read))

    def _starts_again(self, s: State) -> Iterator[Step]:
        if s.pull_request == "merged" or (s.recheck == "wanted" and s.pull_request == "closed"):
            ended = s._replace(saved=s.pull_request, recheck="none")
            yield Step("the reader sees how it ended", ended)
        elif s.recheck == "wanted":
            if self.has(Protection.MARKS_ITS_CLOSE):
                yield Step("it marks its own close", s._replace(recheck="closing"))
            else:
                closed = s._replace(pull_request="closed", recheck="closing")
                yield Step("it closes the pull request without a mark", closed)
                yield Step("it stops after the close", closed._replace(recheck="none"))
        elif s.recheck == "closing" and s.pull_request == "open":
            closed = s._replace(pull_request="closed", recheck="closed")
            yield Step("it closes the pull request to start the checks", closed)
        elif s.pull_request == "closed":
            opened = s._replace(pull_request="open", recheck="opened", checks="none")
            yield Step("it opens the pull request again", opened)
        else:
            yield Step("it saves that the checks start again", s._replace(recheck="none"))

    def _judged(self, s: State, read: Read) -> State:
        if s.recheck == "wanted" and self.has(Protection.KEEPS_A_PRESS):
            return s._replace(read=None)
        lost = s.press_was_lost or s.recheck == "wanted"
        done = s._replace(read=None, recheck="none", press_was_lost=lost)
        if s.saved != "open":
            return done
        if read.commit != s.wanted and self.has(Protection.KNOWS_THE_COMMIT):
            return done
        if read.pull_request in ENDED:
            return done._replace(saved=read.pull_request)
        return done._replace(verdict=read.checks)

    def _owner(self, s: State) -> Iterator[Step]:
        if s.run in GOES_ON and s.wanted:
            yield Step("you cancel the run", s._replace(run="cancelled"))
        if not s.owner_acts:
            return
        done = s._replace(owner_acts=0)
        if s.pull_request == "open":
            closed = done._replace(pull_request="closed", closed_by_owner=True)
            yield Step("you close the pull request", closed)
            yield Step("you merge the pull request", done._replace(pull_request="merged"))
        if s.branch and not s.branch_is_foreign:
            pushed = done._replace(branch_is_foreign=True, checks="none")
            yield Step("you push a commit of yours", pushed)
        if s.checks == "passed" and not s.checked_again:
            again = s._replace(checks="failed", checked_again=True)
            yield Step("the same checks run again and fail", again)
        yield Step("a stranger uses the same branch name", done._replace(stranger=True))

    def _has_work(self, s: State) -> bool:
        if s.gave_up or s.settled or s.saved in ENDED or s.recheck not in {"none", "wanted"}:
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
        if s.branch != s.wanted or s.branch_is_foreign:
            pushed = pushed._replace(checks="none", checked_again=False)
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
    if s.press_was_lost:
        yield "a press of Check again does nothing"
    if s.foreign_was_lost:
        yield "a commit of the owner was replaced"
    if s.run in GOES_ON and s.saved == "closed" and not s.closed_by_owner:
        yield "a run is cancelled although nobody closed its pull request"
    if s.run == "shown" and s.wanted not in s.passed:
        yield "you are shown a commit whose checks never passed"


def broken_when_nothing_moves(s: State) -> Iterator[str]:
    if s.run == "cancelled" and s.pull_request == "open":
        yield "the pull request of a cancelled run stays open"
    shown = s.pull_request != "none" and s.branch == s.wanted
    if s.run == "waiting" and not s.stuck and not shown:
        yield "a run waits for ever for its pull request"
    if s.run in {"waiting", "shown"} and not s.stuck and s.pull_request in ENDED:
        yield "a run does not notice how its pull request ended"
    failed_later = s.checks == "failed" and not s.branch_is_foreign
    if s.run == "shown" and failed_later and s.verdict != "failed":
        yield "a run stays ready although its checks failed later"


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
