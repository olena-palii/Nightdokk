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


class Phase(Enum):
    SERVING = auto()
    ENDING_REQUESTS = auto()
    ENDING_JOBS = auto()
    CLOSING_DATABASE = auto()
    ENDING_EXECUTOR = auto()
    RELEASING_LOCK = auto()
    LEAVING = auto()
    GONE = auto()


class Protection(Enum):
    REFUSE_NEW_STARTS = auto()
    WAIT_FOR_STARTS = auto()
    WAIT_FOR_JOBS = auto()
    DATABASE_BEFORE_EXECUTOR = auto()
    LOCK_LAST = auto()
    DEADLINE = auto()
    EXECUTOR_LOCK = auto()
    STOP_BEATS_RESTART = auto()
    STOP_DURING_THE_START = auto()


@dataclass(frozen=True)
class State:
    asked: Asked = Asked.NOTHING
    user_stopped: bool = False
    phase: Phase = Phase.SERVING
    is_up: bool = False
    start: Work = Work.NONE
    job: Work = Work.NONE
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


_NEXT = {
    Phase.ENDING_REQUESTS: Phase.ENDING_JOBS,
    Phase.ENDING_JOBS: Phase.CLOSING_DATABASE,
    Phase.CLOSING_DATABASE: Phase.ENDING_EXECUTOR,
    Phase.ENDING_EXECUTOR: Phase.RELEASING_LOCK,
    Phase.RELEASING_LOCK: Phase.LEAVING,
}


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
        return replace(state, phase=Phase.ENDING_REQUESTS)

    def _requests(self, state: State) -> Iterator[State]:
        if not state.is_up and state.asked is Asked.NOTHING:
            yield replace(state, is_up=True)
        refuses = state.asked is not Asked.NOTHING and self._has(Protection.REFUSE_NEW_STARTS)
        takes_requests = state.is_up and state.phase in {Phase.SERVING, Phase.ENDING_REQUESTS}
        if takes_requests and state.start is Work.NONE and not refuses:
            late = state.asked is not Asked.NOTHING
            yield replace(state, start=Work.DOING, late_start=late)

    def _ends(self, state: State) -> Iterator[State]:
        for name, work in (("start", state.start), ("job", state.job)):
            if work is not Work.DOING or state.hung:
                continue
            can_end = state.database_open and state.executor
            yield replace(state, **{name: Work.DONE if can_end else Work.CUT})
            if state.hangs:
                yield replace(state, hung=True, hangs=state.hangs - 1)

    def _background(self, state: State) -> Iterator[State]:
        if state.is_up and state.asked is Asked.NOTHING and state.job is Work.NONE:
            yield replace(state, job=Work.DOING)
        if not state.compressing and state.phase is Phase.SERVING and state.is_up:
            yield replace(state, compressing=True)
        if state.compressing:
            yield replace(state, compressing=False)
        if state.reader is Reader.LOST_EXECUTOR and state.database_open:
            yield replace(state, reader=Reader.SAVED_AS_WAITING)

    def _stop(self, state: State) -> Iterator[State]:
        if state.asked is Asked.NOTHING or state.phase is Phase.SERVING:
            return
        if state.hung and self._has(Protection.DEADLINE):
            yield self._gone(replace(state, late=True))
        if state.phase is Phase.LEAVING:
            yield self._gone(state)
            return
        if not self._may_leave(state):
            return
        after = replace(state, phase=_NEXT[state.phase])
        database_first = self._has(Protection.DATABASE_BEFORE_EXECUTOR)
        match state.phase:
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

    def _may_leave(self, state: State) -> bool:
        if state.phase is Phase.ENDING_REQUESTS and self._has(Protection.WAIT_FOR_STARTS):
            return state.start is not Work.DOING
        if state.phase is Phase.ENDING_JOBS and self._has(Protection.WAIT_FOR_JOBS):
            return state.job is not Work.DOING
        return True

    def _closed(self, state: State) -> State:
        return replace(state, database_open=False, locked=self._has(Protection.LOCK_LAST))

    def _gone(self, state: State) -> State:
        cut = {
            name: Work.CUT
            for name, work in (("start", state.start), ("job", state.job))
            if work is Work.DOING
        }
        return replace(
            state,
            phase=Phase.GONE,
            compressing=False,
            database_open=False,
            locked=False,
            asks_again=state.asked is Asked.RESTART and not state.died,
            **cut,
        )


def broken(state: State) -> set[str]:
    checks = {
        "a start begins after the stop": state.late_start,
        "a start is cut off before the deadline": state.start is Work.CUT and not state.late,
        "a job is cut off before the deadline": state.job is Work.CUT and not state.late,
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
