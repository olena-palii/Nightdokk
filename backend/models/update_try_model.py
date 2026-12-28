from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto

MIGRATIONS = 2


class Protection(Enum):
    TRY_ON_A_COPY = "a version is ready only after it answered on a copy"
    IMAGE_BEFORE_READY = "a version is ready only after its session image is built"
    OWN_FILE = "the try opens the copy, never the database"
    NO_JOBS = "the try runs no jobs, containers or network"
    LOCK = "one backend at a time holds the lock of the database"
    SAVE_BEFORE_THE_STOP = "the old version is stopped only after the switch is saved"
    CHECK_UNDER_THE_LOCK = "the old version checks the migrations while it holds the database"
    SAVE_AGAIN = "a result that could not be saved is saved again until it works"
    GO_ON_WHEN_SAVED = "a saved switch goes on, also when saving it reported a failure"
    SEE_A_CUT = "an update that nobody prepares any more counts as failed"
    ONLY_THE_PAGE = "only an update that changes nothing but the page keeps the backend"
    SHOW_BEFORE_SAVE = "the new page is shown before the result is saved"
    SAVE_AFTER_THE_START = "a failure is saved only when the old version holds the database"


class Quality(Enum):
    GOOD = auto()
    FAILS_AT_ONCE = auto()
    FAILS_AFTER_MIGRATING = auto()
    ONLY_REAL_AT_ONCE = auto()
    ONLY_REAL_AFTER_MIGRATING = auto()


FAILS_ON_THE_COPY = {Quality.FAILS_AT_ONCE, Quality.FAILS_AFTER_MIGRATING}
FAILS_AT_ONCE = {Quality.FAILS_AT_ONCE, Quality.ONLY_REAL_AT_ONCE}


class Phase(Enum):
    NONE = auto()
    PREPARING = auto()
    READY = auto()
    TRYING = auto()
    DONE = auto()
    FAILED = auto()


class Tool(Enum):
    NONE = auto()
    COPY = auto()
    TRY = auto()
    IMAGE = auto()
    LEFT_BEHIND = auto()


PREPARES = {Tool.COPY, Tool.TRY, Tool.IMAGE}


class Backend(Enum):
    NONE = auto()
    OLD = auto()
    NEW = auto()


class Step(Enum):
    OFF = auto()
    CHOOSE = auto()
    WATCH = auto()
    JUDGE = auto()
    CHECKED = auto()
    SERVE = auto()


NOTHING_STARTED = {Step.OFF, Step.CHOOSE, Step.JUDGE, Step.CHECKED}


@dataclass(frozen=True)
class State:
    step: Step = Step.SERVE
    backend: Backend = Backend.OLD
    page: Backend = Backend.OLD
    phase: Phase = Phase.NONE
    unsaved: Phase | None = None
    tool: Tool = Tool.NONE
    migrations: int = 0
    tried: bool = False
    image_built: bool = False
    full: bool = False
    failures: int = 0
    touched: bool = False
    two_backends: bool = False
    stopped_in_vain: bool = False
    corrected: bool = False


class Kind(Enum):
    STEP = "somebody does this sooner or later"
    TROUBLE_ENDS = "this happens in the end, if it stays possible for long enough"
    USER = "the user does not do this without end"


@dataclass(frozen=True)
class Action:
    name: str
    after: State
    kind: Kind = Kind.STEP


@dataclass(frozen=True)
class Model:
    quality: Quality = Quality.GOOD
    migrations: int = MIGRATIONS
    without: Protection | None = None
    failures: int = 3
    left_backend_ends: bool = True
    corrections: bool = False
    only_the_page: bool = False

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def actions(self, state: State) -> Iterator[Action]:
        yield from self._update_command(state)
        yield from self._supervisor(state)
        yield from self._trouble(state)

    def _update_command(self, state: State) -> Iterator[Action]:
        if state.phase is Phase.NONE and not state.full:
            yield Action("npm run update", replace(state, phase=Phase.PREPARING, tool=Tool.COPY))
        elif state.tool is Tool.COPY:
            yield from self._prepared(state, Phase.FAILED)
            if not state.full:
                yield Action("the copy is made", replace(state, tool=Tool.TRY))
        elif state.tool in {Tool.TRY, Tool.LEFT_BEHIND}:
            yield from self._try(state)
        elif state.tool is Tool.IMAGE:
            yield from self._image(state)
        elif self._may_be_corrected(state):
            corrected = replace(state, corrected=True)
            yield Action("a corrected version takes its place", corrected, Kind.USER)

    def _may_be_corrected(self, state: State) -> bool:
        waits = state.phase is Phase.TRYING and state.step in {Step.OFF, Step.CHOOSE}
        return self.corrections and waits and not state.corrected and not state.full

    def _prepared(self, state: State, phase: Phase) -> Iterator[Action]:
        ended = replace(state, tool=Tool.NONE)
        yield from self._saves(state, phase.name, replace(ended, phase=phase), ended)

    def _try(self, state: State) -> Iterator[Action]:
        if not self.has(Protection.OWN_FILE):
            yield Action(
                "the try migrates the database", replace(state, migrations=self.migrations)
            )
        if not self.has(Protection.NO_JOBS):
            yield Action("the try stops containers", replace(state, touched=True))
        if state.tool is Tool.LEFT_BEHIND:
            yield Action("the try that was left ends", replace(state, tool=Tool.NONE))
            return
        yield from self._prepared(state, Phase.FAILED)
        if not self.has(Protection.TRY_ON_A_COPY):
            yield from self._prepared(state, Phase.READY)
        elif self.quality not in FAILS_ON_THE_COPY and not state.full:
            tried = replace(state, tried=True)
            if self.has(Protection.IMAGE_BEFORE_READY):
                yield Action("the copy answers", replace(tried, tool=Tool.IMAGE))
            else:
                yield from self._prepared(tried, Phase.READY)

    def _image(self, state: State) -> Iterator[Action]:
        yield from self._prepared(state, Phase.FAILED)
        if not state.full:
            built = replace(state, image_built=True)
            yield from self._prepared(built, Phase.READY)
            yield from self._prepared(built, Phase.FAILED)

    def _supervisor(self, state: State) -> Iterator[Action]:
        steps = {
            Step.OFF: self._off,
            Step.CHOOSE: self._choose,
            Step.WATCH: self._watch,
            Step.JUDGE: self._judge,
            Step.CHECKED: self._fall_back,
            Step.SERVE: self._serve,
        }
        yield from self._save_again(state)
        if state.backend is not Backend.NONE and state.step in NOTHING_STARTED:
            yield from self._left_backend(state)
        yield from steps[state.step](state)

    def _left_backend(self, state: State) -> Iterator[Action]:
        if self.left_backend_ends:
            ended = replace(state, backend=Backend.NONE)
            yield Action("the backend that was left ends", ended, Kind.TROUBLE_ENDS)
        migrates = state.backend is Backend.NEW and state.migrations < self.migrations
        if migrates and self._quality(state) not in FAILS_AT_ONCE and not state.full:
            later = replace(state, migrations=state.migrations + 1)
            yield Action("the backend that was left migrates", later)

    def _saves(self, state: State, name: str, saved: State, lost: State) -> Iterator[Action]:
        if not state.full:
            yield Action(f"save {name}", saved)
        if state.full or state.failures < self.failures:
            failures = state.failures + (not state.full)
            yield Action(f"save {name} fails", replace(lost, failures=failures))
        if not state.full and state.failures < self.failures:
            unsure = replace(lost, phase=saved.phase, failures=state.failures + 1)
            yield Action(f"save {name} works but reports a failure", unsure)

    def _save_again(self, state: State) -> Iterator[Action]:
        if state.unsaved and self.has(Protection.SAVE_AGAIN):
            saved = replace(state, phase=state.unsaved, unsaved=None)
            yield from self._saves(state, state.unsaved.name, saved, state)

    def _off(self, state: State) -> Iterator[Action]:
        yield Action("npm start", replace(state, step=Step.CHOOSE))

    def _choose(self, state: State) -> Iterator[Action]:
        phase, state = state.phase, replace(state, unsaved=None)
        if phase is Phase.READY:
            old = self._started(state, Backend.OLD)
            yield from self._saves(state, "TRYING", replace(state, phase=Phase.TRYING), old)
        elif phase in {Phase.TRYING, Phase.DONE}:
            tries = phase is Phase.TRYING
            started = self._tried(state) if tries else self._started(state, Backend.NEW)
            yield Action("start the new version", started)
        elif phase is Phase.PREPARING and _is_cut(state):
            old = self._started(state, Backend.OLD)
            yield from self._saves(state, "FAILED", replace(old, phase=Phase.FAILED), old)
        else:
            yield Action("start the old version", self._started(state, Backend.OLD))

    def _tried(self, state: State) -> State:
        started = self._started(state, Backend.NEW)
        works = started.step is Step.SERVE
        return replace(started, step=Step.WATCH if works else Step.JUDGE)

    def _quality(self, state: State) -> Quality:
        return Quality.GOOD if state.corrected else self.quality

    def _started(self, state: State, backend: Backend) -> State:
        if state.backend is not Backend.NONE:
            if self.has(Protection.LOCK):
                return replace(state, step=Step.OFF, unsaved=None)
            state = replace(state, two_backends=True)
        return replace(state, step=Step.SERVE, backend=backend, page=backend)

    def _watch(self, state: State) -> Iterator[Action]:
        failed = replace(state, step=Step.JUDGE, backend=Backend.NONE)
        if state.failures < self.failures:
            moment = replace(failed, failures=state.failures + 1)
            yield Action("the new version fails for a moment", moment)
        if self._quality(state) in FAILS_AT_ONCE or state.full:
            yield Action("the new version cannot start", failed)
        elif state.migrations < self.migrations:
            yield Action("one migration is saved", replace(state, migrations=state.migrations + 1))
        elif self._quality(state) is Quality.GOOD:
            yield from self._ends(replace(state, step=Step.SERVE), Phase.DONE)
        else:
            yield Action("the new version does not answer", failed)

    def _judge(self, state: State) -> Iterator[Action]:
        if self.has(Protection.CHECK_UNDER_THE_LOCK):
            yield from self._fall_back(state)
        elif state.migrations > 0:
            yield Action("wait and try the new version again", replace(state, step=Step.CHOOSE))
        else:
            yield Action("the old version knows the database", replace(state, step=Step.CHECKED))

    def _fall_back(self, state: State) -> Iterator[Action]:
        started = self._started(state, Backend.OLD)
        starts = started.step is Step.SERVE
        if starts and state.migrations > 0 and self.has(Protection.CHECK_UNDER_THE_LOCK):
            starts, started = False, state
        if starts or not self.has(Protection.SAVE_AFTER_THE_START):
            yield from self._ends(started, Phase.FAILED)
        else:
            yield Action("neither starts, so wait", replace(started, step=Step.CHOOSE))

    def _ends(self, state: State, phase: Phase) -> Iterator[Action]:
        yield from self._saves(
            state, phase.name, replace(state, phase=phase), replace(state, unsaved=phase)
        )

    def _serve(self, state: State) -> Iterator[Action]:
        stopped = replace(state, step=Step.CHOOSE, backend=Backend.NONE)
        yield Action("the backend is restarted", stopped, Kind.USER)
        yield Action("stop", replace(stopped, step=Step.OFF, unsaved=None), Kind.USER)
        if state.phase is Phase.TRYING and state.unsaved is None:
            if self.has(Protection.GO_ON_WHEN_SAVED):
                yield Action("go on with the saved switch", stopped)
        elif state.phase is Phase.READY and self._keeps_the_backend:
            yield from self._new_page(state)
        elif state.phase is Phase.READY:
            waits = self.has(Protection.SAVE_BEFORE_THE_STOP)
            lost = state if waits else self._started(stopped, Backend.OLD)
            lost = replace(lost, stopped_in_vain=lost is not state)
            yield from self._saves(state, "TRYING", replace(stopped, phase=Phase.TRYING), lost)

    @property
    def _keeps_the_backend(self) -> bool:
        return self.only_the_page or not self.has(Protection.ONLY_THE_PAGE)

    def _new_page(self, state: State) -> Iterator[Action]:
        shown = replace(state, page=Backend.NEW)
        lost = shown if self.has(Protection.SHOW_BEFORE_SAVE) else state
        yield from self._saves(state, "DONE", replace(shown, phase=Phase.DONE), lost)

    def _trouble(self, state: State) -> Iterator[Action]:
        if state.full:
            yield Action("there is space again", replace(state, full=False), Kind.TROUBLE_ENDS)
        if state.failures >= self.failures:
            return
        later = replace(state, failures=state.failures + 1)
        if not state.full:
            yield Action("the disk is full", replace(later, full=True))
        cut = replace(later, step=Step.OFF, unsaved=None)
        if state.step is not Step.OFF:
            yield Action("the supervisor is killed", cut)
        gone = replace(cut, backend=Backend.NONE, tool=Tool.NONE)
        yield Action("the power fails", gone)
        if state.tool in PREPARES:
            left = replace(later, tool=Tool.LEFT_BEHIND)
            yield Action("the update command is killed", left)


def _is_cut(state: State) -> bool:
    return state.phase is Phase.PREPARING and state.tool not in PREPARES


def broken(state: State, model: Model) -> set[str]:
    results = {Phase.DONE: Backend.NEW, Phase.FAILED: Backend.OLD}
    serves = state.step is Step.SERVE and state.unsaved is None
    runs = state.page if model.only_the_page else state.backend
    checks = {
        "the old version runs on a database it does not know": state.backend is Backend.OLD
        and state.migrations > 0,
        "a version that never answered opens the database": state.backend is Backend.NEW
        and not state.tried,
        "a version that failed on the copy opens the database": state.backend is Backend.NEW
        and model.quality in FAILS_ON_THE_COPY,
        "the new version starts agents in an old image": state.backend is Backend.NEW
        and not state.image_built,
        "the try touches running agents": state.touched,
        "two backends use the database": state.two_backends,
        "the old version is stopped but nothing switches": state.stopped_in_vain,
        "the result names the wrong version": serves and results.get(state.phase, runs) is not runs,
    }
    return {name for name, failed in checks.items() if failed}


@dataclass(frozen=True)
class Explored:
    states: int
    broken: dict[str, list[str]]
    ends: set[Phase]
    never_end: set[State]


def _result(state: State, model: Model) -> Phase | None:
    if state.step is not Step.SERVE or state.unsaved is not None:
        return None
    if _is_cut(state) and model.has(Protection.SEE_A_CUT):
        return Phase.FAILED
    return state.phase if state.phase in {Phase.DONE, Phase.FAILED} else None


def _path_to(state: State, came_from: dict[State, tuple[State, str] | None]) -> list[str]:
    names: list[str] = []
    while (step := came_from[state]) is not None:
        state, name = step
        names.append(name)
    return names[::-1]


def _finished_last(follow: dict[State, set[State]]) -> list[State]:
    seen, order = set[State](), list[State]()
    for first in follow:
        waiting = [(first, False)]
        while waiting:
            state, finished = waiting.pop()
            if finished:
                order.append(state)
            elif state not in seen:
                seen.add(state)
                waiting.append((state, True))
                waiting.extend((after, False) for after in follow[state])
    return order[::-1]


def _groups_that_reach_each_other(follow: dict[State, set[State]]) -> Iterator[set[State]]:
    back: dict[State, set[State]] = {state: set() for state in follow}
    for state, afters in follow.items():
        for after in afters:
            back[after].add(state)
    taken = set[State]()
    for first in _finished_last(follow):
        if first in taken:
            continue
        loop, waiting = {first}, [first]
        while waiting:
            fresh = back[waiting.pop()] - taken - loop
            loop |= fresh
            waiting.extend(fresh)
        taken |= loop
        if len(loop) > 1 or first in follow[first]:
            yield loop


def _never_end(actions: dict[State, list[Action]], ends: set[State]) -> set[State]:
    follow = {
        state: {action.after for action in after if action.kind is not Kind.USER} - ends
        for state, after in actions.items()
        if state not in ends
    }
    acts = {state for state in follow if any(a.kind is not Kind.USER for a in actions[state])}
    never = set(follow) - acts
    for loop in _groups_that_reach_each_other(follow):
        possible = [
            {action.name for action in actions[state] if action.kind is Kind.TROUBLE_ENDS}
            for state in loop
        ]
        if not set[str].intersection(*possible):
            never |= loop
    return never


def explore(model: Model) -> Explored:
    first = State()
    waiting, found = deque([first]), dict[str, list[str]]()
    came_from: dict[State, tuple[State, str] | None] = {first: None}
    actions = dict[State, list[Action]]()
    while waiting:
        state = waiting.popleft()
        for problem in broken(state, model) - found.keys():
            found[problem] = _path_to(state, came_from)
        actions[state] = list(model.actions(state))
        for action in actions[state]:
            if action.after not in came_from:
                came_from[action.after] = (state, action.name)
                waiting.append(action.after)
    ends = {state: result for state in actions if (result := _result(state, model))}
    return Explored(len(actions), found, set(ends.values()), _never_end(actions, set(ends)))
