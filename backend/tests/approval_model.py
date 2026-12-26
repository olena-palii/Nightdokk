from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

FINAL = frozenset({"completed", "failed"})
ACTORS = ("first", "second", "tick")
NEXT_STEP = {"plan": "implement", "implement": ""}


class Protection(StrEnum):
    NAMES_A_STEP = "a request names what it approves"
    NAMES_THE_ATTEMPT = "a request names one attempt, not a step"
    ONE_AT_A_TIME = "approvals and the tick take turns"
    RUN_SAVED_FIRST = "the run is saved before its next step starts"
    REPORTS_NO_MOVE = "an approval that moved nothing is not a success"
    FAILS_UNREADABLE = "a run whose profile cannot be read fails"


class Attempt(NamedTuple):
    step: str
    result: str = "working"


class Place(NamedTuple):
    at: str = "idle"
    past: int = 0


IDLE = Place()


class State(NamedTuple):
    run: str = "running"
    attempts: tuple[Attempt, ...] = (Attempt("plan"),)
    approved: frozenset[int] = frozenset()
    passed: tuple[int, ...] = ()
    first: Place = IDLE
    second: Place = IDLE
    tick: Place = IDLE
    false_success: bool = False
    readable: bool = True
    bad_results: int = 0
    outages: int = 0
    save_failures: int = 0
    start_failures: int = 0
    restarts: int = 0
    damages: int = 0


class Step(NamedTuple):
    label: str
    state: State


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._works(s)
        yield from self._user(s)
        for actor in ("first", "second"):
            yield from self._receives(s, actor)
        yield from self._ticks(s)
        for actor in ACTORS:
            yield from self._moves(s, actor)
        if s.damages:
            damaged = s._replace(readable=False, damages=s.damages - 1)
            yield Step("the stored profile is damaged", damaged)
        if s.restarts:
            calm = s._replace(first=IDLE, second=IDLE, tick=IDLE, restarts=s.restarts - 1)
            yield Step("Nightdokk restarts", calm)

    def _works(self, s: State) -> Iterator[Step]:
        last = s.attempts[-1]
        if last.result != "working":
            return
        yield Step("the step succeeds", _ended(s, "succeeded"))
        if s.bad_results:
            fewer = s._replace(bad_results=s.bad_results - 1)
            for result in ("failed", "red checks", "cancelled"):
                yield Step(f"the step ends: {result}", _ended(fewer, result))

    def _user(self, s: State) -> Iterator[Step]:
        shown = len(s.attempts)
        if s.run == "waiting" and shown not in s.approved:
            yield Step(f"the user approves {shown}", s._replace(approved=s.approved | {shown}))

    def _free(self, s: State) -> bool:
        busy = any(getattr(s, actor) != IDLE for actor in ACTORS)
        return not busy or not self.has(Protection.ONE_AT_A_TIME)

    def _receives(self, s: State, actor: str) -> Iterator[Step]:
        if s.run != "waiting" or getattr(s, actor) != IDLE or not self._free(s):
            return
        for named in s.approved:
            if self._accepts(s, named):
                place = Place("move", len(s.attempts))
                yield Step(f"{actor}: approval of {named} arrives", s._replace(**{actor: place}))

    def _accepts(self, s: State, named: int) -> bool:
        if not self.has(Protection.NAMES_A_STEP):
            return True
        if not self.has(Protection.NAMES_THE_ATTEMPT):
            return s.attempts[named - 1].step == s.attempts[-1].step
        return named == len(s.attempts)

    def _ticks(self, s: State) -> Iterator[Step]:
        last = s.attempts[-1]
        if s.run != "running" or last.result == "working" or s.tick != IDLE or not self._free(s):
            return
        at = {"succeeded": "ask", "cancelled": "cancel"}.get(last.result, "move")
        yield Step("the tick reads the run", s._replace(tick=Place(at, len(s.attempts))))

    def _moves(self, s: State, actor: str) -> Iterator[Step]:
        place: Place = getattr(s, actor)
        done = s._replace(**{actor: IDLE})
        match place.at:
            case "idle":
                return
            case "ask" | "move" if not s.readable:
                failed = self.has(Protection.FAILS_UNREADABLE)
                yield from _saves(s, actor, done._replace(run="failed") if failed else done)
            case "ask":
                yield from _saves(s, actor, done._replace(run="waiting"))
            case "cancel":
                yield from _saves(s, actor, done._replace(run="failed"))
            case "move":
                yield from self._goes_on(s, actor)
            case "save":
                follow = done
                if self.has(Protection.RUN_SAVED_FIRST):
                    follow = s._replace(**{actor: place._replace(at="start")})
                yield from _saves(s, actor, follow._replace(run="running"))
            case "start":
                yield from self._starts(s, actor)
            case _:
                yield from _saves(s, actor, done._replace(run="failed"))

    def _goes_on(self, s: State, actor: str) -> Iterator[Step]:
        place: Place = getattr(s, actor)
        if s.outages:
            false_success = actor != "tick" and not self.has(Protection.REPORTS_NO_MOVE)
            left = s._replace(outages=s.outages - 1, false_success=false_success)
            yield Step(f"{actor}: Podman does not answer", left._replace(**{actor: IDLE}))
        if not _next_step(s, place.past):
            ended = s._replace(run="completed", passed=(*s.passed, place.past))
            yield from _saves(s, actor, ended._replace(**{actor: IDLE}))
            return
        at = "save" if self.has(Protection.RUN_SAVED_FIRST) else "start"
        yield Step(f"{actor}: goes on", s._replace(**{actor: place._replace(at=at)}))

    def _starts(self, s: State, actor: str) -> Iterator[Step]:
        place: Place = getattr(s, actor)
        saved_first = self.has(Protection.RUN_SAVED_FIRST)
        after = IDLE if saved_first else place._replace(at="save")
        attempt = Attempt(_next_step(s, place.past))
        started = s._replace(
            attempts=(*s.attempts, attempt), passed=(*s.passed, place.past), **{actor: after}
        )
        yield Step(f"{actor}: {attempt.step} starts", started)
        if s.start_failures:
            fewer = s._replace(start_failures=s.start_failures - 1)
            fail = Place("fail", place.past)
            yield Step(f"{actor}: the session is not saved", fewer._replace(**{actor: fail}))
            stored = (*s.attempts, attempt._replace(result="failed"))
            broken = started._replace(attempts=stored, start_failures=s.start_failures - 1)
            yield Step(f"{actor}: the container fails", broken._replace(**{actor: fail}))


def _next_step(s: State, past: int) -> str:
    attempt = s.attempts[past - 1]
    if attempt.result == "red checks":
        return attempt.step
    return "plan" if attempt.result == "failed" else NEXT_STEP[attempt.step]


def _ended(s: State, result: str) -> State:
    return s._replace(attempts=(*s.attempts[:-1], s.attempts[-1]._replace(result=result)))


def _saves(s: State, actor: str, saved: State) -> Iterator[Step]:
    yield Step(f"{actor}: saves the run as {saved.run}", saved)
    if s.save_failures:
        fewer = s.save_failures - 1
        lost = s._replace(save_failures=fewer, **{actor: IDLE})
        yield Step(f"{actor}: cannot save the run", lost)
        cut_off = saved._replace(save_failures=fewer, **{actor: IDLE})
        yield Step(f"{actor}: is cut off after saving {saved.run}", cut_off)


def broken_guarantees(s: State) -> Iterator[str]:
    if any(
        s.attempts[number - 1].result == "succeeded" and number not in s.approved
        for number in s.passed
    ):
        yield "a step the user did not approve was passed"
    if len(s.passed) != len(set(s.passed)):
        yield "one approval started two steps"
    if s.run == "waiting" and s.attempts[-1].result != "succeeded":
        yield "the user is asked about a step that has not succeeded"
    if s.false_success:
        yield "an approval that moved nothing was answered as a success"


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
        broken["a run can no longer finish"] = next(iter(stuck))
    return Explored(len(before), broken)


def _can_finish(before: dict[State, list[State]]) -> set[State]:
    waiting = [state for state in before if state.run in FINAL]
    reached = set(waiting)
    while waiting:
        for state in before[waiting.pop()]:
            if state not in reached:
                reached.add(state)
                waiting.append(state)
    return reached
