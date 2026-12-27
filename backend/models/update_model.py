from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Phase(Enum):
    READY = auto()
    CLAIMED = auto()
    TRYING = auto()
    DONE = auto()
    FAILED = auto()


class Version(Enum):
    OLD = auto()
    NEW = auto()


class Copy(Enum):
    NONE = auto()
    FRESH = auto()
    STALE = auto()
    OF_NEW_SCHEMA = auto()
    IN_PLACE = auto()


class Step(Enum):
    DOWN = auto()
    CHOOSE = auto()
    COPY = auto()
    MARK_TRYING = auto()
    START_NEW = auto()
    WATCH_NEW = auto()
    MARK_DONE = auto()
    RESTORE = auto()
    MARK_FAILED = auto()
    START_OLD = auto()
    SERVE = auto()
    SERVE_UNAWARE = auto()


class Protection(Enum):
    END_THE_OLD_FIRST = auto()
    COPY_AGAIN_AFTER_A_CUT = auto()
    MARK_BEFORE_THE_START = auto()
    WATCH_BEFORE_THE_CHOICE = auto()
    MARK_BEFORE_OPENING = auto()
    RESTORE_A_MIGRATED_DATABASE = auto()
    RESTORE_A_DAMAGED_DATABASE = auto()
    KEEP_THE_COPY_UNTIL_SAVED = auto()
    REFUSE_A_HALF_RESTORED_DATABASE = auto()
    WRITE_THE_LOG_FIRST = auto()
    KEEP_WHAT_IS_NOT_MIGRATED = auto()
    LOCK_THE_DATABASE = auto()
    ASK_AGAIN_WHILE_CLAIMED = auto()


@dataclass(frozen=True)
class State:
    step: Step = Step.SERVE
    phase: Phase = Phase.READY
    chosen: Version = Version.OLD
    backend: Version | None = Version.OLD
    opened: bool = True
    schema: Version = Version.OLD
    needed_schema: Version = Version.NEW
    copy: Copy = Copy.NONE
    failures: int = 0
    never_healthy: bool = True
    lost_work: bool = False
    replaced_under_a_backend: bool = False
    old_on_new_schema: bool = False
    damaged: bool = False
    replaced: bool = False
    told: bool = False
    without_its_log: bool = False
    full_disk: bool = False
    opened_without_its_log: bool = False


@dataclass(frozen=True)
class Model:
    without: frozenset[Protection] = frozenset()
    failures: int = 3

    def _has(self, protection: Protection) -> bool:
        return protection not in self.without

    def next_states(self, state: State) -> Iterator[State]:
        yield from self._user_works(state)
        yield from self._supervisor(state)
        serves_after_an_unsaved_end = state.step is Step.SERVE and state.phase is Phase.TRYING
        if state.step is Step.SERVE_UNAWARE or serves_after_an_unsaved_end:
            yield replace(state, step=Step.DOWN, backend=None, opened=False)
        if state.failures < self.failures and state.step is not Step.DOWN:
            down = replace(state, step=Step.DOWN, failures=state.failures + 1)
            yield replace(down, backend=None, opened=False)
            yield down

    def _user_works(self, state: State) -> Iterator[State]:
        if state.opened and state.copy is Copy.FRESH:
            yield replace(state, copy=Copy.STALE)

    def _supervisor(self, state: State) -> Iterator[State]:
        steps = {
            Step.DOWN: self._start_again,
            Step.SERVE_UNAWARE: self._nothing,
            Step.SERVE: self._claim,
            Step.CHOOSE: self._choose,
            Step.COPY: self._copy,
            Step.MARK_TRYING: self._mark_trying,
            Step.START_NEW: self._start_new,
            Step.WATCH_NEW: self._watch,
            Step.MARK_DONE: self._mark_done,
            Step.RESTORE: self._restore,
            Step.MARK_FAILED: self._mark_failed,
            Step.START_OLD: self._start_chosen,
        }
        return steps[state.step](state)

    def _start_again(self, state: State) -> Iterator[State]:
        if state.phase is Phase.TRYING:
            state = replace(state, told=False)
        yield replace(state, step=Step.CHOOSE)
        ended = replace(state, backend=None, opened=False)
        yield replace(ended, step=Step.CHOOSE)
        if state.without_its_log:
            by_an_older_checkout = not state.full_disk
            if by_an_older_checkout or not self._has(Protection.REFUSE_A_HALF_RESTORED_DATABASE):
                unaware = replace(ended, step=Step.SERVE_UNAWARE, backend=Version.OLD, opened=True)
                yield replace(unaware, opened_without_its_log=True)
        elif state.phase is Phase.TRYING and state.schema is Version.OLD and not state.damaged:
            yield replace(ended, step=Step.SERVE_UNAWARE, backend=Version.OLD, opened=True)

    def _nothing(self, _: State) -> Iterator[State]:
        yield from ()

    def _mark_trying(self, state: State) -> Iterator[State]:
        yield replace(state, phase=Phase.TRYING, step=Step.START_NEW)
        yield from self._fails(state, Step.START_OLD)

    def _start_new(self, state: State) -> Iterator[State]:
        watches = self._has(Protection.WATCH_BEFORE_THE_CHOICE)
        then = Step.WATCH_NEW if watches else Step.MARK_DONE
        started = replace(state, step=then, backend=Version.NEW)
        yield started
        yield replace(started, schema=state.needed_schema)
        yield from self._fails(replace(started, damaged=True), then)

    def _mark_failed(self, state: State) -> Iterator[State]:
        yield replace(state, phase=Phase.FAILED, step=Step.START_OLD, copy=Copy.NONE)
        yield from self._fails(state, Step.START_OLD)

    def _fails(self, state: State, then: Step) -> Iterator[State]:
        if state.failures < self.failures:
            yield replace(state, step=then, failures=state.failures + 1)

    def _claim(self, state: State) -> Iterator[State]:
        asks_again = self._has(Protection.ASK_AGAIN_WHILE_CLAIMED)
        if state.phase not in ({Phase.READY, Phase.CLAIMED} if asks_again else {Phase.READY}):
            return
        claimed = replace(state, phase=Phase.CLAIMED, step=Step.COPY)
        if self._has(Protection.END_THE_OLD_FIRST):
            claimed = replace(claimed, backend=None, opened=False)
        yield claimed

    def _choose(self, state: State) -> Iterator[State]:
        if state.phase is Phase.TRYING:
            yield replace(state, step=Step.RESTORE)
        elif state.phase in {Phase.READY, Phase.CLAIMED}:
            yield replace(state, phase=Phase.CLAIMED, step=Step.COPY)
        else:
            yield replace(state, step=Step.START_OLD)

    def _database_is_free(self, state: State) -> bool:
        return state.backend is None or not self._has(Protection.LOCK_THE_DATABASE)

    def _copy(self, state: State) -> Iterator[State]:
        if not self._database_is_free(state):
            yield replace(state, step=Step.DOWN)
            return
        then = Step.MARK_TRYING if self._has(Protection.MARK_BEFORE_THE_START) else Step.START_NEW
        if state.copy is not Copy.NONE and not self._has(Protection.COPY_AGAIN_AFTER_A_CUT):
            yield replace(state, step=then)
            return
        fresh = Copy.FRESH if state.schema is Version.OLD else Copy.OF_NEW_SCHEMA
        yield replace(state, step=then, copy=fresh)
        yield from self._fails(replace(state, copy=Copy.NONE), Step.MARK_FAILED)

    def _watch(self, state: State) -> Iterator[State]:
        ended = replace(state, backend=None, opened=False)
        yield replace(ended, step=Step.RESTORE)
        if state.schema is not state.needed_schema:
            return
        opened = not self._has(Protection.MARK_BEFORE_OPENING)
        yield replace(state, step=Step.MARK_DONE, opened=opened, never_healthy=False)

    def _mark_done(self, state: State) -> Iterator[State]:
        done = replace(state, phase=Phase.DONE, chosen=Version.NEW)
        yield replace(done, step=Step.SERVE, opened=True)
        ended = replace(state, backend=None, opened=False)
        yield from self._fails(ended, Step.RESTORE)

    def _restore(self, state: State) -> Iterator[State]:
        if state.backend is not None and self._has(Protection.LOCK_THE_DATABASE):
            yield replace(state, step=Step.DOWN)
            return
        yield from self._fails(state, Step.DOWN)
        if state.damaged and not self._has(Protection.RESTORE_A_DAMAGED_DATABASE):
            yield replace(state, step=Step.DOWN)
            return
        after = self._after_restore(state)
        if not self._has(Protection.KEEP_THE_COPY_UNTIL_SAVED):
            after = replace(after, copy=Copy.NONE)
        yield replace(after, step=Step.MARK_FAILED)
        yield from self._fails(after, Step.DOWN)
        if after.replaced and not state.replaced:
            if not self._has(Protection.WRITE_THE_LOG_FIRST):
                yield from self._fails(replace(state, without_its_log=True), Step.DOWN)
            full = replace(state, failures=state.failures + 1, full_disk=True)
            yield from self._fails(replace(full, without_its_log=True), Step.DOWN)

    def _after_restore(self, state: State) -> State:
        if state.copy is Copy.IN_PLACE:
            return replace(state, told=True)
        migrated = state.schema is Version.NEW
        restores = migrated and self._has(Protection.RESTORE_A_MIGRATED_DATABASE)
        if state.damaged or not self._has(Protection.KEEP_WHAT_IS_NOT_MIGRATED):
            restores = True
        if not restores or state.copy is Copy.NONE:
            return replace(state, copy=Copy.NONE)
        return replace(
            state,
            schema=Version.NEW if state.copy is Copy.OF_NEW_SCHEMA else Version.OLD,
            lost_work=state.lost_work or state.copy is Copy.STALE,
            replaced_under_a_backend=state.backend is not None,
            copy=Copy.IN_PLACE,
            damaged=False,
            replaced=True,
            without_its_log=False,
            told=True,
        )

    def _start_chosen(self, state: State) -> Iterator[State]:
        if state.phase is Phase.READY:
            yield replace(state, phase=Phase.CLAIMED)
        if state.backend is not None and self._has(Protection.LOCK_THE_DATABASE):
            yield replace(state, step=Step.DOWN)
            return
        old_on_new = state.chosen is Version.OLD and state.schema is Version.NEW
        yield replace(
            state,
            step=Step.SERVE,
            backend=state.chosen,
            opened=True,
            old_on_new_schema=state.old_on_new_schema or old_on_new,
        )


def broken(state: State, *, last: bool) -> set[str]:
    serves = state.step is Step.SERVE and state.opened and state.backend is state.chosen
    results = {Phase.DONE: Version.NEW, Phase.FAILED: Version.OLD}
    checks = {
        "the result names the wrong version": results.get(state.phase, state.chosen)
        is not state.chosen,
        "saved work is lost": state.lost_work,
        "the database is replaced under a backend": state.replaced_under_a_backend,
        "old code runs on the new schema": state.old_on_new_schema,
        "the new version is chosen on the old schema": state.phase is Phase.DONE
        and state.schema is not state.needed_schema,
        "a version that was never healthy is chosen": state.chosen is Version.NEW
        and state.never_healthy,
        "it ends without a running version": last and not serves,
        "the user is not told that the database was replaced": state.phase is Phase.FAILED
        and state.replaced
        and not state.told,
        "the old version runs on a damaged database": serves
        and state.damaged
        and state.phase is Phase.FAILED,
        "a database is opened without its log": state.opened_without_its_log,
        "a claimed version is forgotten": last and state.phase is Phase.CLAIMED and serves,
    }
    return {name for name, failed in checks.items() if failed}


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]
    ends: set[tuple[Version, Phase]]
    stuck: set[State]


def _that_reach(ends: set[State], before: dict[State, set[State]]) -> set[State]:
    reached, waiting = set(ends), list(ends)
    while waiting:
        fresh = before[waiting.pop()] - reached
        reached |= fresh
        waiting.extend(fresh)
    return reached


def explore(model: Model) -> Explored:
    ready_during_a_start = State(step=Step.START_OLD, backend=None, opened=False)
    waiting = [
        replace(start, needed_schema=schema)
        for start in (State(), ready_during_a_start)
        for schema in Version
    ]
    found, ends = set[str](), set[State]()
    before: dict[State, set[State]] = {state: set() for state in waiting}
    while waiting:
        state = waiting.pop()
        after = set(model.next_states(state))
        last = not after or (state.step is Step.SERVE and state.phase in {Phase.DONE, Phase.FAILED})
        found |= broken(state, last=last)
        if last:
            ends.add(state)
        for following in after:
            if following not in before:
                before[following] = set()
                waiting.append(following)
            before[following].add(state)
    stuck = set(before) - _that_reach(ends, before)
    reached = {(state.needed_schema, state.phase) for state in ends}
    return Explored(len(before), found, reached, stuck)
