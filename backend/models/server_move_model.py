from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Start(Enum):
    ENDED = auto()
    ASKED = auto()
    CHECKED = auto()
    HAS_NEW = auto()
    HAS_BOTH = auto()
    RUNS = auto()


class Old(Enum):
    ENDED = auto()
    ASKED = auto()
    RUNS = auto()


class Move(Enum):
    ENDED = auto()
    HAS_TURN = auto()
    COPIES = auto()
    WAITS = auto()


class Back(Enum):
    ENDED = auto()
    HAS_TURN = auto()
    HAS_NEW = auto()
    LOOKED = auto()
    UNMARKED = auto()
    WAITS = auto()


class Protection(Enum):
    CHECK_AGAIN = auto()
    NEW_HOLDS_OLD_LOCK = auto()
    LOCKS_BEFORE_OLD_DATA = auto()
    BACK_HOLDS_NEW_LOCK = auto()
    COPY_HOLDS_OLD_LOCK = auto()
    MOVE_SEES_LEFT_OLD = auto()
    BACK_SEES_LEFT_NEW = auto()


@dataclass(frozen=True)
class State:
    has_old_data: bool = True
    marked: bool = False
    typed: Start = Start.ENDED
    moved: Start = Start.ENDED
    by_hand: Old = Old.ENDED
    brought_back: Old = Old.ENDED
    move: Move = Move.ENDED
    back: Back = Back.ENDED
    turn: str | None = None
    new_lock: str | None = None
    old_lock: str | None = None
    left_new: bool = False
    left_old: bool = False
    kills: int = 0
    changes: int = 0


def _may_start(state: State) -> bool:
    return state.marked or not state.has_old_data


def _released(state: State, owner: str) -> State:
    return replace(
        state,
        turn=None if state.turn == owner else state.turn,
        new_lock=None if state.new_lock == owner else state.new_lock,
        old_lock=None if state.old_lock == owner else state.old_lock,
    )


@dataclass(frozen=True)
class Model:
    without: frozenset[Protection] = frozenset()
    old_beside_left_new: bool = False
    new_beside_left_old: bool = False

    def _has(self, protection: Protection) -> bool:
        return protection not in self.without

    def next_states(self, state: State) -> Iterator[State]:
        if state.left_new:
            yield replace(state, left_new=False)
        if state.left_old:
            yield replace(state, left_old=False)
        if state.typed is Start.ENDED:
            yield replace(state, typed=Start.ASKED)
        if state.by_hand is Old.ENDED:
            yield replace(state, by_hand=Old.ASKED)
        yield from self._start(state, "typed", state.typed)
        yield from self._start(state, "moved", state.moved)
        yield from self._old(state, "by_hand", state.by_hand)
        yield from self._old(state, "brought_back", state.brought_back)
        yield from self._move(state)
        yield from self._back(state)

    def _start(self, state: State, name: str, own: Start) -> Iterator[State]:
        ended = replace(_released(state, name), **{name: Start.ENDED})
        if own is not Start.ENDED:
            yield ended
        if own is Start.RUNS:
            yield replace(ended, left_new=True)
        if own is Start.ASKED and _may_start(state):
            yield replace(state, **{name: Start.CHECKED})
        elif own is Start.CHECKED and state.new_lock is None:
            yield replace(state, **{name: Start.HAS_NEW}, new_lock=name)
        elif own is Start.HAS_NEW and not self._locks_old(state):
            yield replace(state, **{name: Start.HAS_BOTH})
        elif own is Start.HAS_NEW and state.old_lock is None:
            yield replace(state, **{name: Start.HAS_BOTH}, old_lock=name)
        elif own is Start.HAS_BOTH and self._may_run(state):
            yield replace(state, **{name: Start.RUNS})
        elif own is Start.RUNS and state.changes == 0:
            yield replace(_released(state, name), **{name: Start.CHECKED}, changes=1)

    def _locks_old(self, state: State) -> bool:
        is_known = state.has_old_data or self._has(Protection.LOCKS_BEFORE_OLD_DATA)
        return is_known and self._has(Protection.NEW_HOLDS_OLD_LOCK)

    def _may_run(self, state: State) -> bool:
        is_limit = state.left_old and not self.new_beside_left_old
        sees_move = _may_start(state) or not self._has(Protection.CHECK_AGAIN)
        return sees_move and not is_limit and not state.left_new

    def _old(self, state: State, name: str, own: Old) -> Iterator[State]:
        if own is not Old.ENDED:
            yield replace(_released(state, name), **{name: Old.ENDED})
        if own is Old.RUNS:
            yield replace(_released(state, name), **{name: Old.ENDED}, left_old=True)
        is_limit = state.left_new and not self.old_beside_left_new
        if own is Old.ASKED and state.old_lock is None and not state.left_old and not is_limit:
            yield replace(state, **{name: Old.RUNS}, old_lock=name, has_old_data=True)

    def _move(self, state: State) -> Iterator[State]:
        ended = replace(_released(state, "move"), move=Move.ENDED)
        if state.move is not Move.ENDED and state.kills == 0:
            yield replace(ended, kills=1)
        if state.move is Move.ENDED and state.turn is None:
            yield replace(state, move=Move.HAS_TURN, turn="move")
        elif state.move is Move.HAS_TURN:
            yield ended
            yield from self._prepare(state)
        elif state.move is Move.COPIES:
            yield ended
            lock = None if state.old_lock == "move" else state.old_lock
            yield self._new_child(replace(state, marked=True, old_lock=lock))
        elif state.move is Move.WAITS and state.moved is Start.ENDED:
            yield ended

    def _prepare(self, state: State) -> Iterator[State]:
        if _may_start(state):
            yield self._new_child(state)
        elif state.left_old and self._has(Protection.MOVE_SEES_LEFT_OLD):
            return
        elif not self._has(Protection.COPY_HOLDS_OLD_LOCK):
            yield replace(state, move=Move.COPIES)
        elif state.old_lock is None:
            yield replace(state, move=Move.COPIES, old_lock="move")

    def _new_child(self, state: State) -> State:
        if state.moved is not Start.ENDED:
            return replace(_released(state, "move"), move=Move.ENDED)
        return replace(state, move=Move.WAITS, moved=Start.ASKED)

    def _back(self, state: State) -> Iterator[State]:
        ended = replace(_released(state, "back"), back=Back.ENDED)
        if state.back is not Back.ENDED and state.kills == 0:
            yield replace(ended, kills=1)
        if state.back is Back.ENDED:
            if state.turn is None and state.has_old_data:
                yield replace(state, back=Back.HAS_TURN, turn="back")
        elif state.back is Back.WAITS:
            if state.brought_back is Old.ENDED:
                yield ended
        else:
            yield ended
            yield from self._way_back(state)

    def _way_back(self, state: State) -> Iterator[State]:
        if state.back is Back.HAS_TURN and state.new_lock is None:
            lock = "back" if self._has(Protection.BACK_HOLDS_NEW_LOCK) else None
            yield replace(state, back=Back.HAS_NEW, new_lock=lock)
        elif state.back is Back.HAS_NEW and state.old_lock is None:
            if not state.left_new or not self._has(Protection.BACK_SEES_LEFT_NEW):
                yield replace(state, back=Back.LOOKED)
        elif state.back is Back.LOOKED:
            yield replace(state, back=Back.UNMARKED, marked=False)
        elif state.back is Back.UNMARKED and state.brought_back is Old.ENDED:
            yield replace(state, back=Back.WAITS, brought_back=Old.ASKED)


def broken(state: State) -> set[str]:
    new_runs = state.left_new or Start.RUNS in {state.typed, state.moved}
    old_runs = state.left_old or Old.RUNS in {state.by_hand, state.brought_back}
    checks = {
        "both servers run": new_runs and old_runs,
        "two new servers run": state.typed is state.moved is Start.RUNS,
        "the new server runs although the move was taken back": new_runs and not _may_start(state),
        "the old server runs while its data is copied": old_runs and state.move is Move.COPIES,
    }
    return {name for name, failed in checks.items() if failed}


def explore(model: Model) -> tuple[int, set[str]]:
    waiting = [State(), State(has_old_data=False)]
    seen, found = set(waiting), set[str]()
    while waiting:
        state = waiting.pop()
        found |= broken(state)
        after = set(model.next_states(state))
        waiting.extend(after - seen)
        seen |= after
    return len(seen), found
