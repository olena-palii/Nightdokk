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
    ONLY_ENDED = auto()
    KEEP_ARCHIVE = auto()
    SCAN_BEFORE_READERS = auto()
    SKIP_LIVE_CONTAINER = auto()
    ARCHIVE_BEFORE_UNLINK = auto()
    COMPRESS_LAST = auto()


@dataclass(frozen=True)
class State:
    ended: bool = False
    container: bool = True
    log: File = File.LOG
    temporary: File = File.NONE
    archive: File = File.NONE
    start: Start = Start.SCAN
    found: bool = False
    ending: Step = Step.IDLE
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
        if state.start is not Start.SCAN and not state.ended:
            yield replace(state, ended=True, ending=Step.CREATE)
        if state.start is not Start.SERVING:
            yield from self._start(state)
        for step, name in ((state.ending, "ending"), (state.background, "background")):
            if step is not Step.IDLE:
                after, then = self._archive(state, step, name)
                yield replace(after, **{name: then})
                if state.failures:
                    failed = replace(state, failures=state.failures - 1, clean=False)
                    yield replace(failed, **{name: Step.IDLE})
        if state.crashes:
            yield State(
                state.ended,
                state.container,
                state.log,
                state.temporary,
                state.archive,
                failures=state.failures,
                crashes=state.crashes - 1,
            )

    def _container(self, state: State) -> Iterator[State]:
        yield replace(state, container=False)
        if state.log is File.NONE:
            yield replace(state, log=File.AGENT)
        if state.archive is File.NONE:
            yield replace(state, archive=File.AGENT, clean=False)

    def _finds(self, state: State) -> bool:
        return (
            self._has(Protection.RETRY_AT_START)
            and (state.ended or not self._has(Protection.ONLY_ENDED))
            and state.log is not File.NONE
        )

    def _cut_off(self, state: State) -> Iterator[State]:
        begun = state.start is not Start.SCAN and state.ending is Step.IDLE
        if begun and state.failures:
            failures = state.failures - 1
            yield replace(state, start=Start.SCAN, failures=failures, clean=False)

    def _start(self, state: State) -> Iterator[State]:
        yield from self._cut_off(state)
        match state.start:
            case Start.SCAN:
                clean = state.ended and state.archive is File.NONE
                found = self._finds(state)
                yield replace(state, start=Start.READERS, found=found, clean=clean)
            case Start.READERS:
                late = not self._has(Protection.SCAN_BEFORE_READERS)
                found = self._finds(state) if late else state.found
                yield replace(state, start=Start.STOP, found=found)
            case Start.STOP:
                yield replace(
                    state, start=Start.CHECK, container=state.container and not state.ended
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

    def _archive(self, state: State, step: Step, name: str) -> tuple[State, Step]:
        unlink_first = not self._has(Protection.ARCHIVE_BEFORE_UNLINK)
        keep_existing = name == "background" and self._has(Protection.KEEP_ARCHIVE)
        match step:
            case Step.CREATE if state.log is not File.NONE:
                return replace(state, temporary=File.HALF), Step.WRITE
            case Step.WRITE:
                log = File.NONE if unlink_first else state.log
                return replace(state, temporary=state.log, log=log), Step.REPLACE
            case Step.REPLACE if keep_existing and state.archive is not File.NONE:
                return replace(state, temporary=File.NONE), Step.IDLE
            case Step.REPLACE if state.temporary is not File.NONE:
                return replace(state, archive=state.temporary, temporary=File.NONE), Step.UNLINK
            case Step.UNLINK:
                return replace(state, log=File.NONE), Step.IDLE
            case _:
                return state, Step.IDLE


def broken(state: State) -> set[str]:
    background = state.background is not Step.IDLE
    done = state.start is Start.SERVING and not background and state.ending is Step.IDLE
    checks = {
        "the log is lost": File.LOG not in (state.log, state.archive),
        "a session that has not ended is touched": background and not state.ended,
        "a file is read while its container runs": background and state.container,
        "two workers compress one log": state.two_workers,
        "a clean start leaves the log uncompressed": done
        and state.clean
        and state.archive is not File.LOG,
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
