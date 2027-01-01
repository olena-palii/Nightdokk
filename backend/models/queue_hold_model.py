from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

PLACES = 2
SIGN_IN_WAIT = 2
LONG_AGO = SIGN_IN_WAIT


class Protection(StrEnum):
    SIGN_IN_HOLDS = "a sign-in failure holds the queue"
    ONE_TRY = "after the wait only one run tries the sign-in"
    WAIT_ENDS = "the wait after a sign-in failure ends by itself"
    LIMIT_HOLDS = "a usage limit holds the queue"
    PAUSED_FIRST = "paused runs continue before the queue does"
    SAVED_ENDINGS = "an ending holds the queue as soon as it is saved"
    FAILED_RESUME_HOLDS = "a paused run that failed to continue still holds the queue"
    COUNT_RESUMED = "a continued run takes its place before the round sees it"
    FRESH_CHECK = "every start is checked, not every round of starts"


class State(NamedTuple):
    queue: int = 4
    working: int = 0
    paused: int = 0
    resumed: int = 0
    resume_failed: bool = False
    ending: bool = False
    trying: tuple[bool, ...] = ()
    signed_in: bool = True
    failed_ago: int | None = None
    limit: int = 0
    disk_full: bool = False
    checked: bool = False
    early: bool = False
    into_limit: bool = False
    into_full_disk: bool = False
    sign_outs: int = 0
    limits: int = 0
    full_disks: int = 0


class Step(NamedTuple):
    label: str
    state: State


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._queue_moves(s)
        yield from self._tries(s)
        yield from self._works(s)
        yield from self._world(s)

    def _held(self, s: State) -> bool:
        if s.disk_full:
            return True
        if s.ending and not self.has(Protection.SAVED_ENDINGS):
            return False
        lost = s.resume_failed and not self.has(Protection.FAILED_RESUME_HOLDS)
        limited = s.limit or (s.paused and not lost and self.has(Protection.PAUSED_FIRST))
        if limited and self.has(Protection.LIMIT_HOLDS):
            return True
        if s.failed_ago is None or not self.has(Protection.SIGN_IN_HOLDS):
            return False
        if s.failed_ago < SIGN_IN_WAIT or not self.has(Protection.WAIT_ENDS):
            return True
        return self.has(Protection.ONE_TRY) and any(s.trying)

    def _queue_moves(self, s: State) -> Iterator[Step]:
        resumed = s.resumed if self.has(Protection.COUNT_RESUMED) else 0
        if not s.queue or s.working + resumed + len(s.trying) >= PLACES:
            return
        fresh = self.has(Protection.FRESH_CHECK)
        if not fresh and not s.checked and not self._held(s):
            yield Step("the queue is checked once", s._replace(checked=True))
        if (fresh and not self._held(s)) or (not fresh and s.checked):
            known = s.failed_ago is not None
            started = s._replace(
                queue=s.queue - 1,
                trying=tuple(sorted((*s.trying, known))),
                early=s.failed_ago is not None and s.failed_ago < SIGN_IN_WAIT,
                into_limit=s.limit > 0,
                into_full_disk=s.disk_full,
            )
            yield Step("a run leaves the queue", started)

    def _tries(self, s: State) -> Iterator[Step]:
        for known in sorted(set(s.trying)):
            rest = list(s.trying)
            rest.remove(known)
            left = s._replace(trying=tuple(rest))
            if not s.signed_in:
                yield Step("a run fails signed out", left._replace(failed_ago=0, ending=True))
            elif s.limit:
                paused = left._replace(paused=s.paused + 1, failed_ago=None)
                yield Step("a run starts into the limit", paused)
            else:
                yield Step("a run works", left._replace(working=s.working + 1, failed_ago=None))

    def _works(self, s: State) -> Iterator[Step]:
        if s.working:
            yield Step("a run ends", s._replace(working=s.working - 1))
        if s.working and s.limit:
            left = s._replace(working=s.working - 1, paused=s.paused + 1)
            yield Step("a working run pauses for the limit", left)
        if s.paused and not s.limit:
            continued = s._replace(paused=s.paused - 1, resumed=s.resumed + 1, resume_failed=False)
            yield Step("a paused run continues", continued)
            yield Step("a paused run fails to continue", s._replace(resume_failed=True))
        if s.resumed:
            seen = s._replace(resumed=s.resumed - 1, working=s.working + 1)
            yield Step("the round sees a continued run", seen)
        if s.ending:
            yield Step("a saved ending is carried out", s._replace(ending=False))

    def _world(self, s: State) -> Iterator[Step]:
        if s.failed_ago is not None and s.failed_ago < LONG_AGO:
            yield Step("time passes", s._replace(failed_ago=s.failed_ago + 1))
        if s.limit:
            yield Step("the limit resets", s._replace(limit=0))
        if not s.signed_in:
            yield Step("you sign in", s._replace(signed_in=True))
        if s.disk_full:
            yield Step("you free the disk", s._replace(disk_full=False))
        if s.signed_in and s.sign_outs:
            out = s._replace(signed_in=False, sign_outs=s.sign_outs - 1)
            yield Step("the provider signs out", out)
        if not s.limit and s.limits and s.working:
            hit = s._replace(limit=1, limits=s.limits - 1, paused=s.paused + 1)
            yield Step("a run reaches the limit", hit._replace(working=s.working - 1))
        if not s.disk_full and s.full_disks:
            yield Step("the disk fills", s._replace(disk_full=True, full_disks=s.full_disks - 1))


def broken_guarantees(s: State) -> Iterator[str]:
    if s.early:
        yield "a run started before the wait after a sign-in failure was over"
    if sum(s.trying) > 1:
        yield "two runs tried a sign-in that is known to be broken"
    if s.into_limit:
        yield "a run started into a known limit"
    if s.into_full_disk:
        yield "a run started on a full disk"
    if s.working + s.resumed + len(s.trying) > PLACES:
        yield "more runs work than there are places"


class Explored(NamedTuple):
    states: int
    broken: dict[str, State]


def explore(model: Model, start: State) -> Explored:
    before: dict[State, list[State]] = {start: []}
    broken: dict[str, State] = {}
    waiting = deque([start])
    while waiting:
        state = waiting.popleft()
        found = list(broken_guarantees(state))
        for guarantee in found:
            broken.setdefault(guarantee, state)
        if found:
            continue
        for step in model.steps(state):
            if step.state not in before:
                before[step.state] = []
                waiting.append(step.state)
            before[step.state].append(state)
    stuck = set(before) - _can_finish(before)
    if stuck and not broken:
        broken["the queue waits for ever"] = next(iter(stuck))
    return Explored(len(before), broken)


def _busy(s: State) -> bool:
    return bool(s.working or s.paused or s.resumed or s.trying)


def _can_finish(before: dict[State, list[State]]) -> set[State]:
    waiting = [s for s in before if not (s.queue or _busy(s))]
    reached = set(waiting)
    while waiting:
        for state in before[waiting.pop()]:
            if state not in reached:
                reached.add(state)
                waiting.append(state)
    return reached
