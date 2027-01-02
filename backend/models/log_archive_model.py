from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class File(Enum):
    NONE = auto()
    HALF = auto()
    LOG = auto()
    AGENT = auto()


class Start(Enum):
    SCAN = auto()
    READERS = auto()
    STOP = auto()
    CHECK = auto()
    SERVING = auto()


class Step(Enum):
    IDLE = auto()
    CREATE = auto()
    WRITE = auto()
    REPLACE = auto()
    UNLINK = auto()


class Protection(Enum):
    RETRY_AT_START = auto()
    ONLY_ARCHIVED = auto()
    KEEP_COMPRESSED = auto()
    SCAN_BEFORE_READERS = auto()
    SKIP_LIVE_CONTAINER = auto()
    COMPRESS_BEFORE_UNLINK = auto()
    COMPRESS_LAST = auto()


@dataclass(frozen=True)
class State:
    archived: bool = False
    container: bool = True
    log: File = File.LOG
    temporary: File = File.NONE
    compressed: File = File.NONE
    start: Start = Start.SCAN
    found: bool = False
    archiving: Step = Step.IDLE
    background: Step = Step.IDLE
    clean: bool = True
    two_workers: bool = False
    failures: int = 1
    crashes: int = 2


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def _has(self, protection: Protection) -> bool:
        return self.without is not protection

    def next_states(self, state: State) -> Iterator[State]:
        if state.container:
            yield from self._container(state)
        if state.start is not Start.SCAN and not state.archived:
            yield replace(state, archived=True, archiving=Step.CREATE)
        if state.start is not Start.SERVING:
            yield from self._start(state)
        for step, name in ((state.archiving, "archiving"), (state.background, "background")):
            if step is not Step.IDLE:
                after, then = self._compress(state, step)
                yield replace(after, **{name: then})
                if state.failures:
                    failed = replace(state, failures=state.failures - 1, clean=False)
                    yield replace(failed, **{name: Step.IDLE})
        if state.crashes:
            yield State(
                state.archived,
                state.container,
                state.log,
                state.temporary,
                state.compressed,
                failures=state.failures,
                crashes=state.crashes - 1,
            )

    def _container(self, state: State) -> Iterator[State]:
        yield replace(state, container=False)
        if state.log is File.NONE:
            yield replace(state, log=File.AGENT)
        if state.compressed is File.NONE:
            yield replace(state, compressed=File.AGENT, clean=False)

    def _finds(self, state: State) -> bool:
        return (
            self._has(Protection.RETRY_AT_START)
            and (state.archived or not self._has(Protection.ONLY_ARCHIVED))
            and state.log is not File.NONE
        )

    def _cut_off(self, state: State) -> Iterator[State]:
        begun = state.start is not Start.SCAN and state.archiving is Step.IDLE
        if begun and state.failures:
            failures = state.failures - 1
            yield replace(state, start=Start.SCAN, failures=failures, clean=False)

    def _start(self, state: State) -> Iterator[State]:
        yield from self._cut_off(state)
        match state.start:
            case Start.SCAN:
                clean = state.archived and state.compressed is File.NONE
                found = self._finds(state)
                yield replace(state, start=Start.READERS, found=found, clean=clean)
            case Start.READERS:
                late = not self._has(Protection.SCAN_BEFORE_READERS)
                found = self._finds(state) if late else state.found
                yield replace(state, start=Start.STOP, found=found)
            case Start.STOP:
                yield replace(
                    state, start=Start.CHECK, container=state.container and not state.archived
                )
                if state.failures:
                    failures = state.failures - 1
                    yield replace(state, start=Start.CHECK, failures=failures, clean=False)
            case Start.CHECK:
                skip = state.container and self._has(Protection.SKIP_LIVE_CONTAINER)
                step = Step.CREATE if state.found and not skip else Step.IDLE
                two = step is Step.CREATE and state.background is not Step.IDLE
                begun = replace(state, background=step, two_workers=two)
                yield replace(begun, start=Start.SERVING)
                if not self._has(Protection.COMPRESS_LAST):
                    yield from self._cut_off(begun)
            case Start.SERVING:
                pass

    def _compress(self, state: State, step: Step) -> tuple[State, Step]:
        unlink_first = not self._has(Protection.COMPRESS_BEFORE_UNLINK)
        keep_existing = self._has(Protection.KEEP_COMPRESSED)
        match step:
            case Step.CREATE if state.log is not File.NONE:
                return replace(state, temporary=File.HALF), Step.WRITE
            case Step.WRITE:
                log = File.NONE if unlink_first else state.log
                return replace(state, temporary=state.log, log=log), Step.REPLACE
            case Step.REPLACE if keep_existing and state.compressed is not File.NONE:
                return replace(state, temporary=File.NONE), Step.IDLE
            case Step.REPLACE if state.temporary is not File.NONE:
                return replace(state, compressed=state.temporary, temporary=File.NONE), Step.UNLINK
            case Step.UNLINK:
                return replace(state, log=File.NONE), Step.IDLE
            case _:
                return state, Step.IDLE


def broken(state: State) -> set[str]:
    background = state.background is not Step.IDLE
    done = state.start is Start.SERVING and not background and state.archiving is Step.IDLE
    checks = {
        "the log is lost": File.LOG not in (state.log, state.compressed),
        "a session that is not archived is touched": background and not state.archived,
        "a file is read while its container runs": background and state.container,
        "two workers compress one log": state.two_workers,
        "a clean start leaves the log uncompressed": done
        and state.clean
        and state.compressed is not File.LOG,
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
        found |= broken(state)
        fresh = set(model.next_states(state)) - seen
        seen |= fresh
        waiting.extend(fresh)
    return Explored(len(seen), found)
