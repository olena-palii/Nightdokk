from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Phase(Enum):
    LAUNCH = auto()
    WATCH = auto()
    DONE = auto()


class Backend(Enum):
    NONE = auto()
    STARTING = auto()
    HEALTHY = auto()
    HUNG = auto()


class Protection(Enum):
    NO_LAUNCH_AFTER_STOP = auto()
    WAIT_FOR_THE_OLD_ONE = auto()
    END_AN_UNHEALTHY_ONE = auto()
    KILL_AT_THE_DEADLINE = auto()
    LIMIT_RESTARTS = auto()


RESTARTS = 3


@dataclass(frozen=True)
class State:
    phase: Phase = Phase.LAUNCH
    backend: Backend = Backend.NONE
    second: bool = False
    signalled: bool = False
    stop_requested: bool = False
    restarts: int = 0


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def _has(self, protection: Protection) -> bool:
        return self.without is not protection

    def next_states(self, state: State) -> Iterator[State]:
        if state.phase is Phase.DONE:
            return
        if not state.stop_requested:
            runs = state.backend is not Backend.NONE
            yield replace(state, stop_requested=True, signalled=state.signalled or runs)
        if state.phase is Phase.LAUNCH:
            yield from self._launch(state)
        elif state.backend is not Backend.NONE:
            yield from self._watch(state)

    def _launch(self, state: State) -> Iterator[State]:
        yield replace(state, phase=Phase.DONE)
        if state.stop_requested and self._has(Protection.NO_LAUNCH_AFTER_STOP):
            return
        second = state.backend is not Backend.NONE
        yield replace(
            state, phase=Phase.WATCH, backend=Backend.STARTING, second=second, signalled=False
        )

    def _watch(self, state: State) -> Iterator[State]:
        if state.backend is Backend.STARTING:
            yield replace(state, backend=Backend.HEALTHY)
        if state.backend is not Backend.HUNG:
            yield replace(state, backend=Backend.HUNG)
            yield self._exited(state)
            if self._may_restart(state):
                yield self._restarting(state)
        elif state.signalled and self._has(Protection.KILL_AT_THE_DEADLINE):
            yield self._exited(state)
        if state.backend is not Backend.HEALTHY and not state.signalled:
            if self._has(Protection.END_AN_UNHEALTHY_ONE):
                yield replace(state, signalled=True)
            else:
                yield replace(state, phase=Phase.DONE)

    def _exited(self, state: State) -> State:
        return replace(state, phase=Phase.DONE, backend=Backend.NONE)

    def _may_restart(self, state: State) -> bool:
        limited = self._has(Protection.LIMIT_RESTARTS)
        return (
            state.backend is Backend.HEALTHY
            and not state.stop_requested
            and state.restarts <= RESTARTS
            and not (limited and state.restarts == RESTARTS)
        )

    def _restarting(self, state: State) -> State:
        waits = self._has(Protection.WAIT_FOR_THE_OLD_ONE)
        backend = Backend.NONE if waits else state.backend
        return replace(state, phase=Phase.LAUNCH, backend=backend, restarts=state.restarts + 1)


def broken(state: State, *, last: bool) -> set[str]:
    done = state.phase is Phase.DONE
    checks = {
        "two backends run": state.second,
        "a backend is left behind": done and state.backend is not Backend.NONE,
        "it restarts without a limit": state.restarts > RESTARTS,
        "it never ends": last and not done,
        "a stop is ignored": state.stop_requested
        and state.backend is not Backend.NONE
        and not state.signalled,
    }
    return {name for name, failed in checks.items() if failed}


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]


def explore(model: Model) -> Explored:
    start = State()
    seen, waiting, found = {start}, [start], set[str]()
    while waiting:
        state = waiting.pop()
        after = set(model.next_states(state))
        found |= broken(state, last=not after)
        fresh = after - seen
        seen |= fresh
        waiting.extend(fresh)
    return Explored(len(seen), found)
