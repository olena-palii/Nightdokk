from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto
from itertools import product

ERRORS = (("error",), ("error", "error"), ("half a line and an error",))


class Protection(Enum):
    ONLY_EVENTS_COUNT = auto()
    TAIL_REMOVED = auto()
    CHECKPOINT_KEPT = auto()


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
    handled: tuple[str, ...] = ()
    at: int | None = None
    unsaved: str | None = None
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
        found, file = state.checkpoint, state.file
        if found and found.offset == state.offset and self._has(Protection.TAIL_REMOVED):
            file = file[: found.size]
        return replace(state, file=file, checkpoint=None, at=state.offset)

    def _read(self, state: State, at: int) -> Iterator[State]:
        if at < len(state.log):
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
        checkpoint = state.checkpoint
        if at == state.offset or not self._has(Protection.CHECKPOINT_KEPT):
            checkpoint = Checkpoint(state.offset, len(state.file))
        return replace(state, file=(*state.file, line), checkpoint=checkpoint, unsaved=line)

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
    checks = {
        "an event is lost or repeated": state.handled != events[: len(state.handled)]
        or (state.done and state.handled != events),
        "the saved log differs from the log": state.done and state.file != state.log,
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
