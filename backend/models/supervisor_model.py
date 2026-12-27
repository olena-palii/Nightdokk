from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Phase(Enum):
    LAUNCH = auto()
    PAUSE = auto()
    STUCK_BEFORE_LAUNCH = auto()
    WATCH = auto()
    DONE = auto()


class Backend(Enum):
    NONE = auto()
    STARTING = auto()
    HEALTHY = auto()
    HUNG = auto()


class Build(Enum):
    NONE = auto()
    RUNNING = auto()
    DONE = auto()


class Protection(Enum):
    NO_LAUNCH_AFTER_STOP = auto()
    WAIT_FOR_THE_OLD_ONE = auto()
    END_AN_UNHEALTHY_ONE = auto()
    KILL_AT_THE_DEADLINE = auto()
    LIMIT_RESTARTS = auto()
    LIMIT_CRASHES = auto()
    END_THE_CHILDREN_TOO = auto()
    PREPARE_BEFORE_THE_DEADLINE = auto()
    END_THE_BUILD_TOO = auto()
    WAIT_FOR_THE_PAGES = auto()


RESTARTS = 3
CRASHES = 2


@dataclass(frozen=True)
class State:
    phase: Phase = Phase.LAUNCH
    backend: Backend = Backend.NONE
    child: bool = False
    build: Build = Build.NONE
    second: bool = False
    ready: bool = False
    signalled: bool = False
    stop_requested: bool = False
    restarts: int = 0
    crashes: int = 0


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def _has(self, protection: Protection) -> bool:
        return self.without is not protection

    def stopped_by_the_user(self, state: State) -> Iterator[State]:
        if state.phase is not Phase.DONE and not state.stop_requested:
            runs = state.backend is not Backend.NONE
            yield replace(state, stop_requested=True, signalled=state.signalled or runs)

    def next_states(self, state: State) -> Iterator[State]:
        if state.phase is Phase.DONE:
            return
        if state.phase is Phase.STUCK_BEFORE_LAUNCH:
            if state.stop_requested or self._has(Protection.PREPARE_BEFORE_THE_DEADLINE):
                yield replace(state, phase=Phase.DONE)
        elif state.phase in (Phase.LAUNCH, Phase.PAUSE):
            yield from self._launch(state)
        else:
            if state.build is Build.RUNNING:
                yield replace(state, build=Build.DONE)
                yield replace(state, build=Build.NONE, signalled=True)
            if state.backend is not Backend.NONE:
                yield from self._watch(state)
            elif state.build is not Build.RUNNING or not self._has(Protection.END_THE_BUILD_TOO):
                yield replace(state, phase=Phase.DONE)

    def _launch(self, state: State) -> Iterator[State]:
        yield replace(state, phase=Phase.DONE)
        yield replace(state, phase=Phase.STUCK_BEFORE_LAUNCH)
        if state.stop_requested and self._has(Protection.NO_LAUNCH_AFTER_STOP):
            return
        second = state.backend is not Backend.NONE
        yield replace(
            state,
            phase=Phase.WATCH,
            backend=Backend.STARTING,
            build=Build.RUNNING,
            ready=False,
            second=second,
            signalled=False,
        )

    def _watch(self, state: State) -> Iterator[State]:
        if state.backend is Backend.STARTING:
            yield replace(state, backend=Backend.HEALTHY)
        if state.backend is Backend.HEALTHY:
            yield replace(state, child=True)
        built = state.build is Build.DONE or not self._has(Protection.WAIT_FOR_THE_PAGES)
        if state.backend is Backend.HEALTHY and built and not state.signalled:
            yield replace(state, ready=True)
        if state.backend is not Backend.HUNG:
            yield replace(state, backend=Backend.HUNG)
            yield from self._ends(state)
        elif state.signalled and self._has(Protection.KILL_AT_THE_DEADLINE):
            yield self._exited(state)
            if self._may_recover(state):
                yield self._recovering(state)
        if state.backend is not Backend.HEALTHY and not state.signalled:
            if self._has(Protection.END_AN_UNHEALTHY_ONE):
                yield replace(state, signalled=True)
            else:
                yield replace(state, phase=Phase.DONE)

    def _ends(self, state: State) -> Iterator[State]:
        yield self._exited(state)
        if state.child:
            ended = replace(state, phase=Phase.DONE, backend=Backend.NONE)
            yield replace(ended, build=Build.NONE, ready=False)
        if self._may_restart(state):
            yield self._restarting(state)
        if self._may_recover(state):
            yield self._recovering(state)

    def _child_after_exit(self, state: State) -> bool:
        return state.child and not self._has(Protection.END_THE_CHILDREN_TOO)

    def _exited(self, state: State) -> State:
        child = self._child_after_exit(state)
        return replace(state, child=child, backend=Backend.NONE, signalled=True)

    def _may_restart(self, state: State) -> bool:
        limited = self._has(Protection.LIMIT_RESTARTS)
        return (
            state.backend is Backend.HEALTHY
            and not state.stop_requested
            and state.restarts <= RESTARTS
            and not (limited and state.restarts == RESTARTS)
        )

    def _may_recover(self, state: State) -> bool:
        limited = self._has(Protection.LIMIT_CRASHES)
        was_healthy = state.backend is Backend.HEALTHY or state.restarts + state.crashes > 0
        return (
            was_healthy
            and not state.stop_requested
            and state.crashes <= CRASHES
            and not (limited and state.crashes == CRASHES)
        )

    def _recovering(self, state: State) -> State:
        again = self._restarting(state)
        return replace(again, phase=Phase.PAUSE, restarts=state.restarts, crashes=state.crashes + 1)

    def _restarting(self, state: State) -> State:
        waits = self._has(Protection.WAIT_FOR_THE_OLD_ONE)
        backend = Backend.NONE if waits else state.backend
        return replace(
            state,
            phase=Phase.LAUNCH,
            backend=backend,
            child=self._child_after_exit(state),
            build=Build.NONE,
            ready=False,
            restarts=state.restarts + 1,
        )


def broken(state: State, *, last: bool) -> set[str]:
    done = state.phase is Phase.DONE
    checks = {
        "two backends run": state.second,
        "a backend is left behind": done and state.backend is not Backend.NONE,
        "a child of an old backend runs": state.child
        and state.phase in (Phase.LAUNCH, Phase.PAUSE),
        "a build is left behind": done and state.build is Build.RUNNING,
        "old pages are shown with a new backend": state.ready and state.build is not Build.DONE,
        "it restarts without a limit": state.restarts > RESTARTS,
        "it starts again after crashes without a limit": state.crashes > CRASHES,
        "only the user can end it": last and not done,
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
        fresh = (after | set(model.stopped_by_the_user(state))) - seen
        seen |= fresh
        waiting.extend(fresh)
    return Explored(len(seen), found)
