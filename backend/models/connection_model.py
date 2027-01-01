from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

MINUTE = 2
LONG = 4
NEVER = -1
WAITING = frozenset({"lost", "limit"})
OVER = frozenset({"completed", "failed", "cancelled"})

NO_FAILURE = "a session never fails because of a break that was seen"
HELD = "an agent continues by itself only after one minute without a break or a sleep"
CLOSED_STAYS = "after an accepted cancel or archive no agent continues"
ONE_AGENT = "two agents never work at once"
NO_RETRY = "an agent that the service refused is not started again"
NO_LOOP = "an agent that fails without a break is not started again"
WAITS = "nothing waits for ever once the connection holds"


class Rule(StrEnum):
    WAIT = "a reported lost connection pauses the session"
    SILENCE = "a silent agent pauses if a break was seen since its last output"
    ERROR_FAILS = "an error that the service answered with fails, also right after a break"
    BREAK_ONLY = "a silent agent fails if no break was seen"
    NO_MAXIMUM = "a lost connection has no maximum number of tries"
    MINUTE = "the connection has to hold for one minute"
    LIMIT_TOO = "a pause for a usage limit waits for the connection too"
    UNWATCHED = "time that nobody watched counts as a break, such as a sleep of any length"
    NOTE_START = "the first check after a start is compared with the clocks at the start"
    KEEP_CHECKING = "the connection is checked while a session waits, not only while one runs"
    HOLDS_AT_START = "a resume looks at the connection again right before the agent starts"
    ANSWERED = "a resume waits for the answer of a check that is under way"
    LOOK_AGAIN = "the connection is checked again before a silent agent stops"
    CHECK_CLOSING = "a resume looks for a cancel and an archive when it is saved"
    CHECK_PAUSE = "a resume is saved only for the pause it was decided on"


ALL_RULES = frozenset(Rule)


class State(NamedTuple):
    session: str = "running"
    up: bool = True
    clean: int = MINUTE
    since: int = NEVER
    compared: bool = False
    asked: str = ""
    has_asked: bool = False
    unwatched: bool = False
    was_cut: bool = False
    saw_break: bool = False
    silent: bool = False
    resume: str = ""
    closing: bool = False
    tries: int = 0
    breaks: int = 2
    sleeps: int = 2
    limits: int = 1
    faults: int = 1
    messages: int = 1
    broken: frozenset[str] = frozenset()

    def breaks_rule(self, guarantee: str) -> "State":
        return self._replace(broken=self.broken | {guarantee})

    def rests(self, session: str) -> "State":
        return self._replace(session=session, was_cut=False, saw_break=False, silent=False)

    def older(self, ticks: int) -> "State":
        since = NEVER if self.since == NEVER else min(self.since + ticks, LONG)
        return self._replace(since=since)


START = State()


class Step(NamedTuple):
    label: str
    state: State
    optional: bool = False


@dataclass(frozen=True)
class Model:
    rules: frozenset[Rule] = ALL_RULES

    def has(self, rule: Rule) -> bool:
        return rule in self.rules

    def world(self, s: State) -> Iterator[Step]:
        if s.up and s.breaks:
            cut = s._replace(up=False, breaks=s.breaks - 1)
            yield Step("the connection breaks", cut, optional=True)
        if not s.up:
            yield Step("the connection is back", s._replace(up=True))
        for label, ticks in (("sleeps briefly", 0), ("sleeps and wakes", LONG)) if s.sleeps else ():
            slept = s.older(ticks)._replace(sleeps=s.sleeps - 1, clean=0, unwatched=True)
            cut = slept._replace(was_cut=s.was_cut or s.session == "running")
            yield Step(f"the computer {label}", cut, optional=True)
        if (s.has_asked and not s.asked) or not self._checks(s):
            later = s.older(1)._replace(has_asked=False, clean=min(s.clean + 1, MINUTE))
            yield Step("half a minute passes", later)

    def _checks(self, s: State) -> bool:
        return s.session == "running" or self.has(Rule.KEEP_CHECKING)

    def watch(self, s: State) -> Iterator[Step]:
        if not s.asked:
            if not s.has_asked and self._checks(s):
                answer = "up" if s.up else "down"
                asked = s._replace(asked=answer, has_asked=True)
                if not s.up:
                    cut = s.was_cut or s.session == "running"
                    asked = asked._replace(clean=0, was_cut=cut)
                yield Step("a check is asked", asked)
            return
        answered = self._answered(s, s.asked)
        yield Step("a check fails" if s.asked == "down" else "a check succeeds", answered)

    def _answered(self, s: State, answer: str) -> State:
        answered = s._replace(asked="", unwatched=False, compared=True)
        running = s.session == "running"
        if answer == "down":
            down = answered._replace(since=NEVER, clean=0)
            if running:
                down = down._replace(was_cut=True, saw_break=True)
            return down
        known = s.compared or self.has(Rule.NOTE_START)
        unwatched = s.unwatched and known and self.has(Rule.UNWATCHED)
        if unwatched and running:
            answered = answered._replace(saw_break=True)
        since = 0 if unwatched or s.since == NEVER else s.since
        return answered._replace(since=since)

    def _look(self, s: State) -> State:
        return self._answered(s, "up" if s.up else "down")

    def holds(self, s: State) -> bool:
        held = s.since >= (MINUTE if self.has(Rule.MINUTE) else 0)
        answered = not s.asked or not self.has(Rule.ANSWERED)
        return held and answered

    def agent(self, s: State) -> Iterator[Step]:
        if s.session != "running":
            return
        if s.was_cut or not s.up:
            yield Step("the agent reports a lost connection", self._lost(s))
        if s.was_cut and not s.silent:
            yield Step("the agent falls silent", s._replace(silent=True), optional=True)
        if s.up and not s.silent:
            going = s._replace(was_cut=False, saw_break=False)
            yield Step("the agent goes on", going, optional=True)
            if not s.was_cut:
                yield Step("the agent finishes", s.rests("completed"))
                if s.limits:
                    limited = s.rests("limit")._replace(limits=s.limits - 1)
                    yield Step("the usage limit is reached", limited, optional=True)
        if not self.has(Rule.LOOK_AGAIN):
            yield Step("it stays silent too long", self._silent(s), optional=True)
        elif not s.asked:
            yield Step("it stays silent too long", self._silent(self._look(s)), optional=True)
        if s.up:
            yield Step("the service refuses the agent", self._refused(s), optional=True)

    def _lost(self, s: State) -> State:
        gives_up = s.tries > 1 and not self.has(Rule.NO_MAXIMUM)
        if gives_up or not self.has(Rule.WAIT):
            return s.rests("failed").breaks_rule(NO_FAILURE)
        return s.rests("lost")._replace(tries=min(s.tries + 1, 2))

    def _refused(self, s: State) -> State:
        if s.saw_break and not self.has(Rule.ERROR_FAILS):
            return s.rests("lost").breaks_rule(NO_RETRY)
        return s.rests("failed")

    def _silent(self, s: State) -> State:
        if s.saw_break and self.has(Rule.SILENCE):
            return s.rests("lost")
        if not s.saw_break and not self.has(Rule.BREAK_ONLY):
            again = s.rests("lost")
            return again if s.was_cut else again.breaks_rule(NO_LOOP)
        failed = s.rests("failed")
        return failed.breaks_rule(NO_FAILURE) if s.was_cut else failed

    def _may_continue(self, s: State) -> bool:
        free = s.session == "limit" and not self.has(Rule.LIMIT_TOO)
        return free or self.holds(s)

    def scheduler(self, s: State) -> Iterator[Step]:
        if s.session in WAITING and not s.resume and not s.closing and self._may_continue(s):
            yield Step("a resume is decided", s._replace(resume=s.session))
        if not s.resume:
            return
        over = s._replace(resume="")
        if s.closing and self.has(Rule.CHECK_CLOSING):
            yield Step("the resume finds a cancel", over)
        elif s.session != s.resume and self.has(Rule.CHECK_PAUSE):
            yield Step("the resume finds the session changed", over)
        elif self.has(Rule.HOLDS_AT_START) and not self._may_continue(self._look_at_start(s)):
            yield Step("the resume finds the connection gone", self._look_at_start(over))
        elif s.session not in OVER:
            yield Step("the agent continues", self._continues(s, over))
            if s.faults:
                yield Step("the agent cannot start", over._replace(faults=s.faults - 1))
        else:
            yield Step("the resume finds the session over", over)

    def _look_at_start(self, s: State) -> State:
        return s if s.asked and self.has(Rule.ANSWERED) else self._look(s)

    def _continues(self, s: State, over: State) -> State:
        started = over.rests("running")
        if s.clean < MINUTE or not s.up:
            started = started.breaks_rule(HELD)
        if s.closing:
            started = started.breaks_rule(CLOSED_STAYS)
        if s.session == "running":
            started = started.breaks_rule(ONE_AGENT)
        return started

    def user(self, s: State) -> Iterator[Step]:
        if s.session in OVER:
            return
        if s.closing:
            yield Step("the cancel is carried out", s.rests("cancelled"))
            return
        yield Step("a cancel is accepted", s._replace(closing=True), optional=True)
        if s.session in WAITING and s.messages:
            started = s.rests("running")._replace(messages=0)
            yield Step("a message starts the agent", started, optional=True)

    def restarts(self, s: State) -> Iterator[Step]:
        if s.faults:
            fresh = s._replace(faults=s.faults - 1, since=NEVER, asked="")
            fresh = fresh._replace(has_asked=False, resume="", unwatched=True, compared=True)
            yield Step("Nightdokk restarts", fresh, optional=True)

    def steps(self, s: State) -> Iterator[Step]:
        yield from self.world(s)
        yield from self.watch(s)
        yield from self.agent(s)
        yield from self.scheduler(s)
        yield from self.user(s)
        yield from self.restarts(s)


class Explored(NamedTuple):
    states: int
    broken: dict[str, list[str]]


type Origins = dict[State, tuple[State, str] | None]


def explore(model: Model, start: State = START, *, until: str = "") -> Explored:
    came_from: Origins = {start: None}
    before: dict[State, list[State]] = {}
    queue = deque([start])
    broken: dict[str, list[str]] = {}
    while queue and until not in broken:
        state = queue.popleft()
        for guarantee in state.broken:
            broken.setdefault(guarantee, _path(came_from, state))
        if state.broken:
            continue
        steps = list(model.steps(state))
        for certain in (step.state for step in steps if not step.optional):
            before.setdefault(certain, []).append(state)
        for step in steps:
            if step.state not in came_from:
                came_from[step.state] = (state, step.label)
                queue.append(step.state)
    if not broken and (stuck := _never_works_again(came_from, before)):
        broken[WAITS] = _path(came_from, stuck)
    return Explored(len(came_from), broken)


def _never_works_again(came_from: Origins, before: dict[State, list[State]]) -> State | None:
    ends = [state for state in came_from if state.session not in WAITING]
    reached, queue = set(ends), deque(ends)
    while queue:
        for earlier in before.get(queue.popleft(), []):
            if earlier not in reached:
                reached.add(earlier)
                queue.append(earlier)
    return next((state for state in came_from if state not in reached), None)


def _path(came_from: Origins, state: State) -> list[str]:
    labels: list[str] = []
    while (previous := came_from[state]) is not None:
        state, label = previous
        labels.append(label)
    return labels[::-1]
