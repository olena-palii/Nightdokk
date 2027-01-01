from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Protection(Enum):
    WAIT_FOR_THE_END = "the next scripts start only after the ones before have ended"
    END_WHAT_IS_LEFT = "the keeper ends a backend that ended scripts left behind"
    GO_BACK = "scripts that end before they serve give way to the ones before"
    DEADLINE = "scripts that never serve are ended"
    TELL_THE_FAILURE = "the scripts before are told that the new ones failed"
    REMEMBER_A_STOP = "after a stop the keeper starts nothing"
    OWN_SCRIPTS = "a version is started only by its own scripts"
    OPEN_BEFORE_THE_RESULT = "a start counts only when the site is open too"
    STOP_BESIDE_A_BACKEND = "nothing starts while something that was left does not end"


class Quality(Enum):
    GOOD = auto()
    SCRIPTS_CRASH_AT_ONCE = auto()
    SCRIPTS_CRASH_WITH_A_BACKEND = auto()
    SCRIPTS_HANG = auto()
    SITE_DOES_NOT_OPEN = auto()
    BACKEND_FAILS = auto()


class Version(Enum):
    NONE = auto()
    OLD = auto()
    NEW = auto()


class Step(Enum):
    BEGIN = auto()
    LAUNCHED = auto()
    SERVE = auto()
    HAND_OVER = auto()
    HUNG = auto()


class Phase(Enum):
    READY = auto()
    TRYING = auto()
    DONE = auto()
    FAILED = auto()


TROUBLE = 2
TRIES = 3


@dataclass(frozen=True)
class State:
    keeper: bool = True
    alone: bool = False
    scripts: Version = Version.OLD
    step: Step = Step.SERVE
    backend: Version = Version.OLD
    phase: Phase = Phase.READY
    failure: bool = False
    asked: Version = Version.NONE
    asked_failure: bool = False
    may_go_back: bool = False
    stop: bool = False
    trouble: int = 0
    tries: int = 0
    two_backends: bool = False
    started_after_a_stop: bool = False
    untold: bool = False
    beside_a_backend: bool = False


@dataclass(frozen=True)
class Action:
    name: str
    after: State
    must_happen: bool = True


@dataclass(frozen=True)
class Model:
    quality: Quality = Quality.GOOD
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def actions(self, state: State) -> Iterator[Action]:
        if state.scripts is not Version.NONE:
            yield from self._scripts(state)
            yield from self._trouble(state)
        elif state.keeper:
            yield from self._keeper(state)
        elif not state.stop:
            yield Action("npm start", self._by_hand(state), must_happen=False)
        if state.keeper and self._is_early(state):
            yield from self._keeper(state)
        if state.scripts is Version.NEW and not state.alone and state.may_go_back:
            yield from self._deadline(state)
        if not state.stop and (state.keeper or state.scripts is not Version.NONE):
            yield Action("Ctrl+C", replace(state, stop=True), must_happen=False)

    def _is_early(self, state: State) -> bool:
        asks = state.step is Step.HAND_OVER and state.asked is not Version.NONE
        return asks and not self.has(Protection.WAIT_FOR_THE_END)

    def _scripts(self, state: State) -> Iterator[Action]:
        if state.stop and (state.step is not Step.HUNG or state.alone):
            yield Action("the scripts stop", self._ended(state, left=False))
        elif state.stop:
            yield Action("hung scripts are killed after a stop", self._ended(state, left=True))
        elif state.step is Step.BEGIN:
            yield from self._begin(state)
        elif state.step is Step.LAUNCHED:
            yield from self._launched(state)
        elif state.step is Step.SERVE:
            yield from self._serve(state)
        elif state.step is Step.HAND_OVER:
            yield Action("the scripts end", self._ended(state, left=False))

    def _begin(self, state: State) -> Iterator[Action]:
        is_new = state.scripts is Version.NEW
        if is_new and self.quality is Quality.SCRIPTS_CRASH_AT_ONCE:
            yield Action("the new scripts crash", self._ended(state, left=True))
            return
        if is_new and self.quality is Quality.SCRIPTS_HANG:
            yield Action("the new scripts hang", replace(state, step=Step.HUNG))
            return
        wanted = Version.OLD
        if state.phase is Phase.DONE or (state.phase is Phase.TRYING and not state.failure):
            wanted = Version.NEW
        if wanted is state.scripts or state.alone or not self.has(Protection.OWN_SCRIPTS):
            yield from self._launch(state, wanted)
        else:
            yield Action("ask for the other scripts", self._asks(state, wanted))

    def _asks(self, state: State, wanted: Version) -> State:
        return replace(state, step=Step.HAND_OVER, asked=wanted, asked_failure=state.failure)

    def _launch(self, state: State, wanted: Version) -> Iterator[Action]:
        if state.backend is not Version.NONE:
            yield Action("the database is locked", self._ended(state, left=True))
            return
        tries = state.tries + (wanted is Version.NEW)
        launched = replace(state, step=Step.LAUNCHED, backend=wanted, tries=min(tries, TRIES))
        yield Action("start the backend", launched)

    def _launched(self, state: State) -> Iterator[Action]:
        is_new = state.scripts is Version.NEW
        if is_new and self.quality is Quality.SCRIPTS_CRASH_WITH_A_BACKEND:
            yield Action("the new scripts crash", self._ended(state, left=True))
        elif state.backend is Version.NEW and self._does_not_start(state):
            failed = replace(state, failure=True, backend=Version.NONE, step=Step.BEGIN)
            yield Action("the new version does not start", failed)
        else:
            phase = state.phase
            if phase is Phase.TRYING:
                phase = Phase.DONE if state.backend is Version.NEW else Phase.FAILED
            yield Action("it serves", replace(state, step=Step.SERVE, phase=phase))

    def _does_not_start(self, state: State) -> bool:
        if self.quality is Quality.SITE_DOES_NOT_OPEN and state.scripts is Version.NEW:
            return self.has(Protection.OPEN_BEFORE_THE_RESULT)
        return self.quality is Quality.BACKEND_FAILS

    def _serve(self, state: State) -> Iterator[Action]:
        closed = self.quality is Quality.SITE_DOES_NOT_OPEN and state.scripts is Version.NEW
        if closed:
            yield Action("the scripts end without a site", self._ended(state, left=False))
        elif state.phase is Phase.READY:
            stopped = replace(state, phase=Phase.TRYING, backend=Version.NONE, step=Step.BEGIN)
            yield Action("save the switch and stop the old backend", stopped)

    def _ended(self, state: State, *, left: bool) -> State:
        serves = state.step is Step.SERVE
        may_go_back = state.may_go_back and not serves and state.step is not Step.HAND_OVER
        return replace(
            state,
            scripts=Version.NONE,
            step=Step.BEGIN,
            backend=state.backend if left else Version.NONE,
            alone=False,
            failure=False,
            may_go_back=may_go_back,
        )

    def _deadline(self, state: State) -> Iterator[Action]:
        if state.step is Step.HUNG and self.has(Protection.DEADLINE):
            yield Action("the deadline ends the scripts", self._ended(state, left=True))
        elif state.step in {Step.BEGIN, Step.LAUNCHED} and state.trouble < TROUBLE:
            later = replace(state, trouble=state.trouble + 1)
            yield Action(
                "the scripts are too slow", self._ended(later, left=True), must_happen=False
            )

    def _keeper(self, state: State) -> Iterator[Action]:
        has_left = state.backend is not Version.NONE and state.scripts is Version.NONE
        if has_left and not state.untold and self.has(Protection.END_WHAT_IS_LEFT):
            yield Action("end what is left", replace(state, backend=Version.NONE))
            if state.trouble < TROUBLE:
                yield from self._does_not_end(replace(state, trouble=state.trouble + 1))
        elif state.stop and self.has(Protection.REMEMBER_A_STOP):
            yield Action("the keeper ends", replace(state, keeper=False))
        elif state.asked is not Version.NONE:
            back = state.asked is Version.NEW
            yield Action(
                "start the scripts that were asked for",
                self._started(state, state.asked, failure=state.asked_failure, back=back),
            )
        elif state.may_go_back and self.has(Protection.GO_BACK):
            failure = self.has(Protection.TELL_THE_FAILURE)
            back = self._started(state, Version.OLD, failure=failure, back=False)
            yield Action("start the scripts before", back)
        else:
            yield Action("the keeper ends", replace(state, keeper=False, may_go_back=False))

    def _does_not_end(self, state: State) -> Iterator[Action]:
        ends = replace(state, keeper=False, may_go_back=False, asked=Version.NONE)
        if self.has(Protection.STOP_BESIDE_A_BACKEND):
            yield Action("what is left does not end, so the keeper ends", ends, must_happen=False)
        elif state.may_go_back:
            back = self._started(state, Version.OLD, failure=True, back=False)
            yield Action(
                "what is left does not end, and the keeper goes on", back, must_happen=False
            )

    def _started(self, state: State, version: Version, *, failure: bool, back: bool) -> State:
        return replace(
            state,
            scripts=version,
            step=Step.BEGIN,
            failure=failure,
            may_go_back=back,
            asked=Version.NONE,
            asked_failure=False,
            two_backends=state.two_backends or state.scripts is not Version.NONE,
            started_after_a_stop=state.started_after_a_stop or state.stop,
            beside_a_backend=state.beside_a_backend
            or (state.backend is not Version.NONE and not state.untold),
        )

    def _by_hand(self, state: State) -> State:
        chosen = Version.NEW if state.phase is Phase.DONE else Version.OLD
        gone = replace(state, backend=Version.NONE, untold=False)
        started = self._started(gone, chosen, failure=False, back=False)
        return replace(started, keeper=True, tries=0)

    def _trouble(self, state: State) -> Iterator[Action]:
        if state.trouble >= TROUBLE or state.stop:
            return
        later = replace(state, trouble=state.trouble + 1)
        yield Action("the scripts are killed", self._ended(later, left=True), must_happen=False)
        if state.step is Step.LAUNCHED:
            untold = replace(self._ended(later, left=True), untold=True)
            yield Action("killed before the keeper knew the backend", untold, must_happen=False)
        if state.keeper and state.step in {Step.SERVE, Step.LAUNCHED}:
            yield Action(
                "the keeper is killed", replace(later, keeper=False, alone=True), must_happen=False
            )
        gone = replace(self._ended(later, left=False), keeper=False, may_go_back=False)
        gone = replace(gone, asked=Version.NONE, asked_failure=False)
        yield Action("the power fails", gone, must_happen=False)


def broken(state: State, model: Model) -> set[str]:
    serves = state.step is Step.SERVE and state.scripts is not Version.NONE
    ends = not state.keeper and state.scripts is Version.NONE
    untroubled = state.trouble == 0
    good = model.quality is Quality.GOOD
    checks = {
        "two scripts run at once": state.two_backends,
        "something starts after a stop": state.started_after_a_stop,
        "something starts beside a backend that the keeper knows": state.beside_a_backend,
        "a stop leaves a backend behind": ends
        and state.stop
        and untroubled
        and state.backend is not Version.NONE,
        "Nightdokk ends by itself": ends and not state.stop and untroubled,
        "a version runs with the scripts of another": serves
        and not state.alone
        and untroubled
        and state.backend is not state.scripts,
        "the result names the wrong version": serves
        and state.phase in {Phase.DONE, Phase.FAILED}
        and state.backend is not (Version.NEW if state.phase is Phase.DONE else Version.OLD),
        "a good update fails": good and untroubled and state.phase is Phase.FAILED,
        "a bad update counts as done": not good
        and not state.alone
        and untroubled
        and state.phase is Phase.DONE,
        "a failed version is tried again and again": untroubled and state.tries >= TRIES,
    }
    return {name for name, failed in checks.items() if failed}


@dataclass(frozen=True)
class Explored:
    states: int
    broken: dict[str, list[str]]
    never_end: set[State]
    ends: set[Phase]


def _path_to(state: State, came_from: dict[State, tuple[State, str] | None]) -> list[str]:
    names: list[str] = []
    while (step := came_from[state]) is not None:
        state, name = step
        names.append(name)
    return names[::-1]


def _is_settled(state: State) -> bool:
    serves = state.step is Step.SERVE and state.phase in {Phase.DONE, Phase.FAILED}
    return serves or (not state.keeper and state.scripts is Version.NONE)


def _never_end(follow: dict[State, set[State]]) -> set[State]:
    settled = {state for state in follow if _is_settled(state)}
    while fresh := {
        state
        for state, after in follow.items()
        if state not in settled and after and after <= settled
    }:
        settled |= fresh
    return set(follow) - settled


def explore(model: Model) -> Explored:
    first = State()
    waiting, found = deque([first]), dict[str, list[str]]()
    came_from: dict[State, tuple[State, str] | None] = {first: None}
    follow = dict[State, set[State]]()
    while waiting:
        state = waiting.popleft()
        for problem in broken(state, model) - found.keys():
            found[problem] = _path_to(state, came_from)
        actions = list(model.actions(state))
        follow[state] = {action.after for action in actions if action.must_happen}
        for action in actions:
            if action.after not in came_from:
                came_from[action.after] = (state, action.name)
                waiting.append(action.after)
    ends = {state.phase for state in follow if state.step is Step.SERVE and _is_settled(state)}
    return Explored(len(follow), found, _never_end(follow), ends)
