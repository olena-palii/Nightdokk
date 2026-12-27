from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Phase(Enum):
    NONE = auto()
    PREPARING = auto()
    READY = auto()
    CLAIMED = auto()
    DONE = auto()
    FAILED = auto()


class Shown(Enum):
    BUTTON = auto()
    PROGRESS = auto()
    STUCK = auto()
    SUCCESS = auto()


class Protection(Enum):
    LOCK_THE_COMMAND = auto()
    A_SESSION_OF_ITS_OWN = auto()
    LOOK_AT_THE_LOCK = auto()
    REFUSE_DURING_A_SWITCH = auto()
    COMPARE_THE_RUNNING_COMMIT = auto()
    GIVE_UP_WAITING_FOR_A_SWITCH = auto()


@dataclass(frozen=True)
class State:
    phase: Phase = Phase.NONE
    new_runs: bool = False
    backend_runs: bool = True
    looking: int = 0
    working: int = 0
    started_by_backend: bool = False
    switch_is_stuck: bool = False
    replaced_a_switch: bool = False
    presses: int = 2
    terminals: int = 1
    failures: int = 2


@dataclass(frozen=True)
class Model:
    without: frozenset[Protection] = frozenset()

    def _has(self, protection: Protection) -> bool:
        return protection not in self.without

    def shown(self, state: State) -> Shown:
        cut = state.working == 0 and self._has(Protection.LOOK_AT_THE_LOCK)
        if state.phase is Phase.PREPARING and not cut:
            return Shown.PROGRESS
        if state.phase in {Phase.READY, Phase.CLAIMED}:
            gives_up = self._has(Protection.GIVE_UP_WAITING_FOR_A_SWITCH)
            return Shown.STUCK if state.switch_is_stuck and gives_up else Shown.PROGRESS
        compared = state.new_runs or not self._has(Protection.COMPARE_THE_RUNNING_COMMIT)
        return Shown.SUCCESS if state.phase is Phase.DONE and compared else Shown.BUTTON

    def next_states(self, state: State) -> Iterator[State]:
        yield from self._requests(state)
        yield from self._command(state)
        yield from self._supervisor(state)
        yield from self._failures(state)

    def _requests(self, state: State) -> Iterator[State]:
        missing = not state.new_runs
        if state.backend_runs and state.presses > 0 and missing:
            pressed = replace(state, presses=state.presses - 1)
            starts = self.shown(state) is Shown.BUTTON
            begun = replace(pressed, looking=state.looking + 1, started_by_backend=True)
            yield begun if starts else pressed
        if state.terminals > 0:
            yield replace(state, terminals=state.terminals - 1, looking=state.looking + 1)

    def _command(self, state: State) -> Iterator[State]:
        if state.looking > 0:
            looked = replace(state, looking=state.looking - 1)
            locked = state.working > 0 and self._has(Protection.LOCK_THE_COMMAND)
            switching = state.phase is Phase.CLAIMED
            if locked or (switching and self._has(Protection.REFUSE_DURING_A_SWITCH)):
                yield looked
            else:
                yield replace(
                    looked,
                    working=state.working + 1,
                    phase=Phase.PREPARING,
                    replaced_a_switch=state.replaced_a_switch or switching,
                )
        if state.working > 0 and state.phase is Phase.PREPARING:
            ended = replace(state, working=state.working - 1)
            if not state.new_runs:
                yield replace(ended, phase=Phase.READY)
            yield replace(ended, phase=Phase.FAILED)

    def _supervisor(self, state: State) -> Iterator[State]:
        if state.switch_is_stuck:
            return
        if state.phase is Phase.READY and state.backend_runs:
            yield replace(state, phase=Phase.CLAIMED)
        if state.phase is Phase.CLAIMED and state.backend_runs:
            yield self._without_backend(state)
        if not state.backend_runs:
            if state.phase is Phase.CLAIMED:
                yield replace(state, phase=Phase.DONE, new_runs=True, backend_runs=True)
                yield replace(state, phase=Phase.FAILED, backend_runs=True)
            else:
                yield replace(state, backend_runs=True)

    def _without_backend(self, state: State) -> State:
        ended = replace(state, backend_runs=False)
        if state.started_by_backend and not self._has(Protection.A_SESSION_OF_ITS_OWN):
            return replace(ended, working=0, looking=0)
        return ended

    def _failures(self, state: State) -> Iterator[State]:
        if state.failures == 0:
            return
        failed = replace(state, failures=state.failures - 1)
        if state.working > 0:
            yield replace(failed, working=0)
        if state.backend_runs and state.phase in {Phase.READY, Phase.CLAIMED}:
            yield replace(failed, switch_is_stuck=True)
        if state.backend_runs:
            yield self._without_backend(failed)
        if state.phase is Phase.DONE and state.new_runs and state.backend_runs:
            yield replace(failed, new_runs=False)


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]
    shown: set[Shown]


def _broken(model: Model, before: State, after: State) -> set[str]:
    restarted = before.backend_runs and not after.backend_runs
    checks = {
        "two updates prepare a version": after.working > 1,
        "a switch under way is replaced": after.replaced_a_switch,
        "success is shown by the old version": after.backend_runs
        and model.shown(after) is Shown.SUCCESS
        and not after.new_runs,
        "a restart ends the update": restarted and before.working > after.working,
    }
    return {name for name, failed in checks.items() if failed}


def _goes_on_by_itself(state: State, following: State) -> bool:
    return not (
        following.failures < state.failures
        or following.presses < state.presses
        or following.terminals < state.terminals
    )


def explore(model: Model) -> Explored:
    first = State()
    seen, waiting = {first}, [first]
    broken, shown = set[str](), set[Shown]()
    while waiting:
        state = waiting.pop()
        shown.add(model.shown(state))
        after = set(model.next_states(state))
        quiet = not any(_goes_on_by_itself(state, following) for following in after)
        if quiet and state.backend_runs and model.shown(state) is Shown.PROGRESS:
            broken.add("progress is shown for ever")
        for following in after:
            broken |= _broken(model, state, following)
            if following not in seen:
                seen.add(following)
                waiting.append(following)
    return Explored(len(seen), broken, shown)
