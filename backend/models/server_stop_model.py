from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Asked(Enum):
    NOTHING = auto()
    STOP = auto()
    RESTART = auto()


class Work(Enum):
    NONE = auto()
    DOING = auto()
    CUT = auto()
    DONE = auto()


class Reader(Enum):
    READS = auto()
    LOST_EXECUTOR = auto()
    SAVED_AS_WAITING = auto()


class Cancel(Enum):
    NONE = auto()
    ASKED = auto()
    SAVED = auto()
    STOPPING_AGENT = auto()
    PODMAN_FAILED = auto()
    DONE = auto()


class Door(Enum):
    SHUT = auto()
    BUILDING_PAGES = auto()
    OPENING = auto()
    OPEN = auto()


class Phase(Enum):
    SERVING = auto()
    ENDING_REQUESTS = auto()
    ENDING_REMOTE_ACCESS = auto()
    ENDING_JOBS = auto()
    ENDING_STARTS = auto()
    CLOSING_DATABASE = auto()
    ENDING_EXECUTOR = auto()
    RELEASING_LOCK = auto()
    LEAVING = auto()
    GONE = auto()


class Protection(Enum):
    REFUSE_NEW_STARTS = auto()
    WAIT_FOR_REQUESTS = auto()
    WAIT_FOR_JOBS = auto()
    WAIT_FOR_LOOK = auto()
    WAIT_FOR_STARTS = auto()
    CANCEL_COUNTS_AT_ONCE = auto()
    CANCEL_DURING_THE_STOP = auto()
    STARTS_AFTER_JOBS = auto()
    DATABASE_BEFORE_EXECUTOR = auto()
    LOCK_LAST = auto()
    DEADLINE = auto()
    EXECUTOR_LOCK = auto()
    STOP_BEATS_RESTART = auto()
    STOP_DURING_THE_START = auto()
    CLOSE_THE_DOOR = auto()
    WAIT_FOR_THE_OPENING = auto()
    DOOR_STAYS_SHUT = auto()
    STOP_ENDS_THE_BUILD = auto()


@dataclass(frozen=True)
class State:
    asked: Asked = Asked.NOTHING
    user_stopped: bool = False
    phase: Phase = Phase.SERVING
    is_up: bool = False
    start: Work = Work.NONE
    job: Work = Work.NONE
    look: Work = Work.NONE
    device: Work = Work.NONE
    cancel: Cancel = Cancel.NONE
    door: Door = Door.SHUT
    compressing: bool = False
    reader: Reader = Reader.READS
    hangs: int = 1
    hung: bool = False
    late: bool = False
    died: bool = False
    database_open: bool = True
    locked: bool = True
    executor: bool = True
    next_server: bool = False
    next_executor: bool = False
    late_start: bool = False
    asks_again: bool = False
    build_left: bool = False
    opened_without_database: bool = False


_NEXT = {
    Phase.ENDING_REQUESTS: Phase.ENDING_REMOTE_ACCESS,
    Phase.ENDING_REMOTE_ACCESS: Phase.ENDING_JOBS,
    Phase.ENDING_JOBS: Phase.ENDING_STARTS,
    Phase.ENDING_STARTS: Phase.CLOSING_DATABASE,
    Phase.CLOSING_DATABASE: Phase.ENDING_EXECUTOR,
    Phase.ENDING_EXECUTOR: Phase.RELEASING_LOCK,
    Phase.RELEASING_LOCK: Phase.LEAVING,
}


def _works(state: State) -> tuple[tuple[str, Work], ...]:
    return (
        ("start", state.start),
        ("job", state.job),
        ("look", state.look),
        ("device", state.device),
    )


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def _has(self, protection: Protection) -> bool:
        return self.without is not protection

    def next_states(self, state: State) -> Iterator[State]:
        yield from self._next_server(state)
        if not state.executor and state.reader is Reader.READS and state.phase is not Phase.GONE:
            yield replace(state, reader=Reader.LOST_EXECUTOR)
        if state.phase is Phase.GONE:
            if state.executor:
                yield replace(state, executor=False)
            return
        yield from self._signals(state)
        yield from self._requests(state)
        yield from self._devices(state)
        yield from self._cancels(state)
        yield from self._background(state)
        yield from self._ends(state)
        yield from self._stop(state)
        yield self._gone(replace(state, late=True, died=True))

    def _next_server(self, state: State) -> Iterator[State]:
        if not state.locked and not state.next_server:
            yield replace(state, next_server=True)
        may_start = not state.executor or not self._has(Protection.EXECUTOR_LOCK)
        if state.next_server and not state.next_executor and may_start:
            yield replace(state, next_executor=True)

    def _signals(self, state: State) -> Iterator[State]:
        if not state.is_up and not self._has(Protection.STOP_DURING_THE_START):
            yield replace(state, user_stopped=True)
            return
        if state.asked is not Asked.STOP:
            beats = state.asked is Asked.NOTHING or self._has(Protection.STOP_BEATS_RESTART)
            asked = Asked.STOP if beats else state.asked
            yield self._asked(replace(state, asked=asked, user_stopped=True))
        if state.asked is Asked.NOTHING:
            yield self._asked(replace(state, asked=Asked.RESTART))

    def _asked(self, state: State) -> State:
        if state.phase is not Phase.SERVING:
            return state
        ends_build = self._has(Protection.STOP_ENDS_THE_BUILD)
        is_building = state.door is Door.BUILDING_PAGES
        door = Door.SHUT if is_building and ends_build else state.door
        return replace(state, phase=Phase.ENDING_REQUESTS, door=door)

    def _requests(self, state: State) -> Iterator[State]:
        if not state.is_up and state.asked is Asked.NOTHING:
            yield replace(state, is_up=True)
        refuses = state.asked is not Asked.NOTHING and self._has(Protection.REFUSE_NEW_STARTS)
        takes_requests = state.is_up and state.phase in {Phase.SERVING, Phase.ENDING_REQUESTS}
        if takes_requests and state.start is Work.NONE and not refuses:
            late = state.asked is not Asked.NOTHING
            yield replace(state, start=Work.DOING, late_start=late)

    def _devices(self, state: State) -> Iterator[State]:
        before_the_end = {Phase.SERVING, Phase.ENDING_REQUESTS}
        may_open = state.phase in before_the_end or not self._has(Protection.DOOR_STAYS_SHUT)
        may_build = state.asked is Asked.NOTHING or not self._has(Protection.STOP_ENDS_THE_BUILD)
        match state.door:
            case Door.SHUT if state.is_up and may_open:
                yield replace(state, door=Door.OPENING)
                if may_build:
                    yield replace(state, door=Door.BUILDING_PAGES)
            case Door.BUILDING_PAGES if state.asked is Asked.NOTHING:
                yield replace(state, door=Door.OPENING)
                yield replace(state, door=Door.SHUT)
            case Door.OPENING if state.database_open:
                yield replace(state, door=Door.OPEN)
                yield replace(state, door=Door.SHUT)
            case Door.OPENING:
                yield replace(state, door=Door.SHUT, opened_without_database=True)
            case Door.OPEN:
                if state.device is Work.NONE:
                    yield replace(state, device=Work.DOING)
                if state.cancel is Cancel.NONE:
                    yield replace(state, cancel=Cancel.ASKED)
            case _:
                pass

    def _ends(self, state: State) -> Iterator[State]:
        for name, work in _works(state):
            if work is not Work.DOING or state.hung:
                continue
            can_end = state.database_open and state.executor
            yield replace(state, **{name: Work.DONE if can_end else Work.CUT})
            if state.hangs:
                yield replace(state, hung=True, hangs=state.hangs - 1)

    def _cancels(self, state: State) -> Iterator[State]:
        by_request = state.is_up and state.asked is Asked.NOTHING
        by_job = state.job is Work.DOING and not state.hung
        if state.cancel is Cancel.NONE:
            if by_request:
                yield replace(state, cancel=Cancel.ASKED)
            if by_job and state.database_open:
                yield replace(state, cancel=Cancel.SAVED)
        if state.cancel is Cancel.ASKED and state.database_open:
            yield replace(state, cancel=Cancel.SAVED)
        may_begin = state.asked is Asked.NOTHING or self._has(Protection.CANCEL_DURING_THE_STOP)
        if state.cancel is Cancel.SAVED and may_begin and state.database_open:
            yield replace(state, cancel=Cancel.STOPPING_AGENT)
        if state.cancel is Cancel.STOPPING_AGENT and state.executor and state.database_open:
            yield replace(state, cancel=Cancel.DONE)
            yield replace(state, cancel=Cancel.PODMAN_FAILED)

    def _background(self, state: State) -> Iterator[State]:
        if state.is_up and state.asked is Asked.NOTHING and state.job is Work.NONE:
            yield replace(state, job=Work.DOING)
        if state.asked is Asked.NOTHING and state.look is Work.NONE:
            yield replace(state, look=Work.DOING)
        if not state.compressing and state.phase is Phase.SERVING and state.is_up:
            yield replace(state, compressing=True)
        if state.compressing:
            yield replace(state, compressing=False)
        if state.reader is Reader.LOST_EXECUTOR and state.database_open:
            yield replace(state, reader=Reader.SAVED_AS_WAITING)

    def _stop(self, state: State) -> Iterator[State]:
        if state.asked is Asked.NOTHING or state.phase is Phase.SERVING:
            return
        if self._is_held(state) and self._has(Protection.DEADLINE):
            yield self._gone(replace(state, late=True))
        if state.phase is Phase.LEAVING:
            yield self._gone(state)
            return
        if not self._may_leave(state):
            return
        after = replace(state, phase=_NEXT[state.phase])
        database_first = self._has(Protection.DATABASE_BEFORE_EXECUTOR)
        match state.phase:
            case Phase.ENDING_REMOTE_ACCESS if self._has(Protection.CLOSE_THE_DOOR):
                after = replace(after, door=Door.SHUT if state.door is Door.OPEN else state.door)
            case Phase.CLOSING_DATABASE:
                after = self._closed(after) if database_first else replace(after, executor=False)
            case Phase.ENDING_EXECUTOR:
                after = replace(after, executor=False) if database_first else self._closed(after)
            case Phase.RELEASING_LOCK if self._has(Protection.LOCK_LAST):
                yield self._gone(state)
                return
            case _:
                pass
        yield after

    def _is_held(self, state: State) -> bool:
        return state.hung or state.door is Door.BUILDING_PAGES

    def _may_leave(self, state: State) -> bool:
        match state.phase:
            case Phase.ENDING_REQUESTS:
                return self._has(Protection.STARTS_AFTER_JOBS) or self._starts_ended(state)
            case Phase.ENDING_REMOTE_ACCESS:
                return self._opening_ended(state) and self._requests_ended(state)
            case Phase.ENDING_JOBS:
                return self._jobs_ended(state)
            case Phase.ENDING_STARTS if self._has(Protection.STARTS_AFTER_JOBS):
                return self._starts_ended(state)
            case _:
                return True

    def _opening_ended(self, state: State) -> bool:
        is_opening = state.door in {Door.BUILDING_PAGES, Door.OPENING}
        return not is_opening or not self._has(Protection.WAIT_FOR_THE_OPENING)

    def _requests_ended(self, state: State) -> bool:
        ended = state.cancel is not Cancel.ASKED and state.device is not Work.DOING
        return ended or not self._has(Protection.WAIT_FOR_REQUESTS)

    def _jobs_ended(self, state: State) -> bool:
        job_ended = state.job is not Work.DOING or not self._has(Protection.WAIT_FOR_JOBS)
        look_ended = state.look is not Work.DOING or state.hung
        return job_ended and (look_ended or not self._has(Protection.WAIT_FOR_LOOK))

    def _starts_ended(self, state: State) -> bool:
        if not self._has(Protection.WAIT_FOR_STARTS):
            return True
        counted = {Cancel.STOPPING_AGENT}
        if self._has(Protection.CANCEL_COUNTS_AT_ONCE) and self._has(
            Protection.CANCEL_DURING_THE_STOP
        ):
            counted.add(Cancel.SAVED)
        return state.start is not Work.DOING and state.cancel not in counted

    def _closed(self, state: State) -> State:
        return replace(state, database_open=False, locked=self._has(Protection.LOCK_LAST))

    def _gone(self, state: State) -> State:
        cut = {name: Work.CUT for name, work in _works(state) if work is Work.DOING}
        return replace(
            state,
            phase=Phase.GONE,
            compressing=False,
            door=Door.SHUT,
            build_left=state.door is Door.BUILDING_PAGES and not state.died,
            database_open=False,
            locked=False,
            asks_again=state.asked is Asked.RESTART and not state.died,
            **cut,
        )


def _cancelled_agent_goes_on(state: State) -> bool:
    is_saved = state.cancel in {Cancel.SAVED, Cancel.STOPPING_AGENT}
    return is_saved and not state.database_open and not state.late


def broken(state: State) -> set[str]:
    checks = {
        "a start begins after the stop": state.late_start,
        "a start is cut off before the deadline": state.start is Work.CUT and not state.late,
        "a job is cut off before the deadline": state.job is Work.CUT and not state.late,
        "a look is cut off although it answers": (
            state.look is Work.CUT and not state.late and not state.hung
        ),
        "an agent goes on after its cancel": _cancelled_agent_goes_on(state),
        "a request of a device is cut off before the deadline": (
            state.device is Work.CUT and not state.late
        ),
        "a device reaches a server without a database": (
            state.door is Door.OPEN and not state.database_open
        ),
        "the door is opened without a database": state.opened_without_database,
        "a build of the pages outlives the server": state.build_left,
        "a working agent is saved as waiting": state.reader is Reader.SAVED_AS_WAITING,
        "two servers write one log": state.next_server and state.compressing,
        "two executors work at once": state.next_executor and state.executor,
        "a stop starts Nightdokk again": state.user_stopped and state.asks_again,
        "a stop is lost": state.user_stopped and state.asked is Asked.NOTHING,
    }
    return {name for name, failed in checks.items() if failed}


def ends_by_itself(state: State, following: set[State]) -> bool:
    return state.phase is Phase.GONE or any(not after.died for after in following)


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]


def explore(model: Model) -> Explored:
    first = State()
    seen, waiting, found = {first}, [first], set[str]()
    reaches: dict[State, set[State]] = {}
    while waiting:
        state = waiting.pop()
        found |= broken(state)
        reaches[state] = set(model.next_states(state)) - {state}
        fresh = reaches[state] - seen
        seen |= fresh
        waiting.extend(fresh)
    if not all(ends_by_itself(state, following) for state, following in reaches.items()):
        found.add("the stop never ends")
    return Explored(len(seen), found)
