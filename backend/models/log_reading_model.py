from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto
from itertools import product

ERRORS = (("error",), ("error", "error"), ("half a line and an error",))


class Protection(Enum):
    ONLY_EVENTS_COUNT = auto()
    TAIL_KEPT = auto()
    SAVED_LINES_SKIPPED = auto()
    CHECKPOINT_KEPT = auto()
    UNFINISHED_REMOVED = auto()


@dataclass(frozen=True)
class Checkpoint:
    offset: int
    size: int


@dataclass(frozen=True)
class State:
    log: tuple[str, ...]
    offset: int = 0
    file: tuple[str, ...] = ()
    checkpoint: Checkpoint | None = None
    replayed_to: int | None = None
    saved: int = 0
    handled: tuple[str, ...] = ()
    at: int | None = None
    unsaved: str | None = None
    unfinished: bool = False
    errors: tuple[str, ...] | None = None
    done: bool = False
    failures: int = 3


def _is_event(line: str) -> bool:
    return line.startswith("event")


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def _has(self, protection: Protection) -> bool:
        return self.without is not protection

    def next_states(self, state: State) -> Iterator[State]:
        if state.done:
            return
        if state.at is None:
            yield self._open(state)
            return
        if state.failures:
            yield replace(state, at=None, unsaved=None, errors=None, failures=state.failures - 1)
        if state.unsaved is not None:
            yield self._save(state, state.at, state.unsaved)
        elif state.errors is not None:
            yield self._read_error(state, state.at, state.errors)
        else:
            yield from self._read(state, state.at)

    def _open(self, state: State) -> State:
        if state.unfinished:
            kept = state.file[:-1] if self._has(Protection.UNFINISHED_REMOVED) else state.file
            state = replace(state, file=kept, unfinished=False)
        found, file = state.checkpoint, state.file
        if found is None or found.offset != state.offset:
            return replace(state, checkpoint=None, replayed_to=None, at=state.offset)
        if not self._has(Protection.TAIL_KEPT):
            file = file[: found.size]
        return replace(state, file=file, replayed_to=found.size, at=state.offset)

    def _read(self, state: State, at: int) -> Iterator[State]:
        if at < len(state.log):
            if state.failures:
                torn = self._write(state, at, "half a line")
                yield replace(
                    torn, at=None, unsaved=None, unfinished=True, failures=state.failures - 1
                )
            yield self._write(state, at, state.log[at])
        else:
            yield replace(state, done=True)
        if state.failures:
            for errors in ERRORS:
                yield replace(state, errors=errors, failures=state.failures - 1)

    def _read_error(self, state: State, at: int, errors: tuple[str, ...]) -> State:
        if not errors:
            return replace(state, at=None, errors=None)
        return self._write(replace(state, errors=errors[1:]), at, errors[0])

    def _write(self, state: State, at: int, line: str) -> State:
        marked = state.checkpoint is not None and state.checkpoint.offset == state.offset
        if not marked or not self._has(Protection.CHECKPOINT_KEPT):
            checkpoint = Checkpoint(state.offset, len(state.file))
            state = replace(state, checkpoint=checkpoint, replayed_to=None)
        if line in state.log:
            state = replace(state, saved=max(state.saved, at + 1))
        start = state.replayed_to
        if start is not None and self._has(Protection.SAVED_LINES_SKIPPED):
            for place in range(start, len(state.file)):
                if state.file[place] == line:
                    return replace(state, replayed_to=place + 1, unsaved=line)
        return replace(state, file=(*state.file, line), replayed_to=None, unsaved=line)

    def _save(self, state: State, at: int, line: str) -> State:
        counts = _is_event(line) or not self._has(Protection.ONLY_EVENTS_COUNT)
        return replace(
            state,
            offset=at + 1 if counts else state.offset,
            handled=(*state.handled, line) if _is_event(line) else state.handled,
            at=at + 1,
            unsaved=None,
        )


def broken(state: State) -> set[str]:
    events = tuple(line for line in state.log if _is_event(line))
    kept = tuple(line for line in state.file if line in state.log)
    checks = {
        "an event is lost or repeated": state.handled != events[: len(state.handled)]
        or (state.done and state.handled != events),
        "half a line stays in the saved log": "half a line" in state.file and not state.unfinished,
        "a saved line is lost, repeated or moved": kept != state.log[: state.saved],
    }
    return {name for name, failed in checks.items() if failed}


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]


def _logs() -> Iterator[tuple[str, ...]]:
    for length in range(4):
        for kinds in product(("event", "text"), repeat=length):
            yield tuple(f"{kind} {number}" for number, kind in enumerate(kinds))


def explore(model: Model) -> Explored:
    waiting = [State(log) for log in _logs()]
    seen, found = set(waiting), set[str]()
    while waiting:
        state = waiting.pop()
        found |= broken(state)
        fresh = set(model.next_states(state)) - seen
        seen |= fresh
        waiting.extend(fresh)
    return Explored(len(seen), found)
