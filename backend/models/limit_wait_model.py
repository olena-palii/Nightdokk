from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import StrEnum

HOUR = 3
RESET = 5
END = 12

EARLY = "an agent starts before a reset that was known when the scheduler looked"
TWICE = "an agent starts twice within an hour without a known reset"
MOVED = "a wait for something else than the usage limit is moved"
REOPENED = "a session that works or is over is paused again"
STUCK = "a session waits for ever"


class Rule(StrEnum):
    LOOK_FIRST = "the scheduler looks for a learned reset before it starts a due agent"
    SAME_PAUSE = "a pause is moved only if it is still the one that was read"
    HOURLY_ONLY = "only the wait for the hourly try is moved"
    START_DUE = "the scheduler starts a due agent"
    STILL_TO_COME = "only a reset that is still to come moves a pause"


@dataclass(frozen=True)
class Move:
    resume_at: int
    read: tuple[str, int, bool]


@dataclass(frozen=True)
class State:
    now: int = 0
    session: str = "working"
    resume_at: int = 0
    hourly: bool = False
    reset_known: bool = False
    asking: bool = False
    move: Move | None = None
    last_hit: int | None = None
    broken: str = ""
    failures: int = 2
    refusals: int = 3


@dataclass(frozen=True)
class Model:
    without: Rule | None = None

    def _has(self, rule: Rule) -> bool:
        return self.without is not rule

    def next_states(self, state: State) -> Iterator[State]:
        if state.now < END:
            yield replace(state, now=state.now + 1)
        if state.failures:
            yield replace(state, move=None, asking=False, failures=state.failures - 1)
        yield from self._agent(state)
        yield from self._question(state)
        yield from self._scheduler(state)
        if state.session in {"working", "paused"}:
            yield replace(state, session="over")

    def _agent(self, state: State) -> Iterator[State]:
        if state.session != "working":
            return
        yield replace(state, session="over")
        if state.refusals:
            paused = replace(state, session="paused", refusals=state.refusals - 1)
            known = state.reset_known and state.now < RESET
            until = RESET if known else state.now + HOUR
            yield replace(paused, resume_at=until, hourly=not known, last_hit=state.now)
            yield replace(paused, resume_at=state.now + 1, hourly=False, last_hit=None)

    def _question(self, state: State) -> Iterator[State]:
        if not state.asking:
            yield replace(state, asking=True)
        else:
            yield replace(state, asking=False, reset_known=True)

    def _scheduler(self, state: State) -> Iterator[State]:
        if state.move is not None:
            yield self._save(state, state.move)
            return
        if state.session != "paused":
            return
        to_come = state.now < RESET or not self._has(Rule.STILL_TO_COME)
        movable = state.hourly or not self._has(Rule.HOURLY_ONLY)
        due = state.now >= state.resume_at
        looks = self._has(Rule.LOOK_FIRST) or not due
        learned = state.reset_known and to_come and state.resume_at != RESET
        if looks and learned and movable:
            yield replace(state, move=Move(RESET, self._pause(state)))
            return
        if due and self._has(Rule.START_DUE):
            yield self._start(state)

    def continues(self, state: State) -> bool:
        for _ in range(2 * END):
            if state.session != "paused":
                return True
            state = next(self._scheduler(state), replace(state, now=state.now + 1))
        return False

    def _pause(self, state: State) -> tuple[str, int, bool]:
        return state.session, state.resume_at, state.hourly

    def _start(self, state: State) -> State:
        broken, hit = state.broken, state.last_hit
        if state.hourly and state.reset_known and state.now < RESET:
            broken = EARLY
        if hit is not None and state.now < hit + HOUR and not hit < RESET <= state.now:
            broken = TWICE
        return replace(state, session="working", hourly=False, broken=broken)

    def _save(self, state: State, move: Move) -> State:
        state = replace(state, move=None)
        if self._has(Rule.SAME_PAUSE) and move.read != self._pause(state):
            return state
        broken = state.broken
        if state.session != "paused":
            broken = REOPENED
        elif not state.hourly:
            broken = MOVED
        return replace(
            state, session="paused", resume_at=move.resume_at, hourly=False, broken=broken
        )


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]


def explore(model: Model) -> Explored:
    waiting, seen, found = [State()], {State()}, set[str]()
    while waiting:
        state = waiting.pop()
        if state.broken:
            found.add(state.broken)
            continue
        if not model.continues(state):
            found.add(STUCK)
        for following in model.next_states(state):
            if following not in seen:
                seen.add(following)
                waiting.append(following)
    return Explored(len(seen), found)
