from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from itertools import product
from typing import Literal, NamedTuple

HALF = "half a line"
ERRORS = (("error",), ("error", "error"))

type Who = Literal["reader", "old_reader"]


class Protection(StrEnum):
    FILE_FIRST = "a line is in the log before the database moves past it"
    FLUSHED = "a line is flushed to the disk before the database is saved"
    OPENED_AGAIN = "after a failure the log is opened again, and the write is not repeated"
    LINES_BY_REQUEST = "a line counts only for the request that asked for it"
    TAKES_TURNS = "opening, writing and archiving one log take turns"
    LOOKS_FIRST = "a reader looks at the session before it touches the log"
    ONE_LOOK_PER_WRITE = "a write uses the saved place that its first look saw"
    LOOKS_AGAIN = "a reader looks at the session again before it saves"
    ONE_SERVER = "a new server waits until the old one has ended"
    MARKER_FIRST = "the marker is written before the line"
    MARKER_KEPT = "the marker stays until the saved place moves on"
    HALF_LINE_REMOVED = "opening the log removes half a line"
    HALF_LINE_OF_ANY_CONTAINER = "it removes it also when another container wrote it"
    WRITTEN_LINES_SKIPPED = "a line that was written already is not written again"
    TAIL_KEPT = "lines after the saved place are kept"
    ONLY_EVENTS_COUNT = "only a line that the agent surely wrote moves the saved place"


class Marker(NamedTuple):
    container: int
    offset: int
    tail_from: int
    size: int


class Memory(NamedTuple):
    marked: int | None = None
    tail_from: int = 0
    replayed_to: int | None = None


class Reader(NamedTuple):
    container: int = 0
    at: str = "open"
    next_line: int = 0
    line: str = ""
    position: int = 0
    errors: tuple[str, ...] | None = None
    memory: Memory = Memory()
    offset: int = 0

    def opens_again(self) -> "Reader":
        return Reader(self.container)


class State(NamedTuple):
    logs: tuple[tuple[str, ...], ...]
    container: int = 0
    offset: int = 0
    handled: tuple[str, ...] = ()
    file: tuple[str, ...] = ()
    unfinished: bool = False
    marker: Marker | None = None
    reader: Reader = Reader()
    old_reader: Reader | None = None
    turn: str = ""
    late_line: int | None = None
    old_server: str = ""
    written: int = 0
    archived: bool = False
    problem: str = ""
    failures: int = 0
    restarts: int = 0
    ends: int = 0


class Step(NamedTuple):
    label: str
    state: State


def _is_event(line: str) -> bool:
    return line.startswith("event")


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._reads_on(s, "reader", s.reader)
        if s.old_reader is not None:
            yield from self._reads_on(s, "old_reader", s.old_reader)
        yield from self._session(s)
        if s.restarts:
            yield from self._restarts(s)
        if s.old_server:
            landed = s._replace(file=(*s.file, s.old_server), old_server="", unfinished=False)
            yield Step("the old server finishes its write", landed)

    def _reads_on(self, s: State, who: Who, reader: Reader) -> Iterator[Step]:
        match reader.at:
            case "open" | "write" if s.turn and self.has(Protection.TAKES_TURNS):
                return
            case "open" | "write" if self._is_over(s, reader):
                yield Step(f"the {who} sees that the session went on", _ended(s, who))
            case "open":
                yield from self._opens(s, who, reader)
            case "read":
                yield from self._reads(s, who, reader)
            case "write":
                yield from self._begins_write(s, who, reader)
            case "writing":
                yield from self._writes(s, who, reader)
            case "save":
                yield from self._saves(s, who, reader)
            case _:
                return

    def _is_over(self, s: State, reader: Reader) -> bool:
        return self.has(Protection.LOOKS_FIRST) and not _is_read(s, reader)

    def _opens(self, s: State, who: Who, reader: Reader) -> Iterator[Step]:
        s = self._without_half_line(s, reader.container)
        marker, memory = s.marker, Memory()
        if marker is not None and marker[:2] == (reader.container, s.offset):
            memory = Memory(s.offset, marker.tail_from, marker.tail_from)
            if not self.has(Protection.TAIL_KEPT):
                s = s._replace(file=s.file[: marker.tail_from])
        else:
            marker = None
        reads = Reader(reader.container, "read", s.offset, memory=memory)
        yield Step(f"the {who} opens the log", _with(s._replace(marker=marker), who, reads))

    def _without_half_line(self, s: State, container: int) -> State:
        marker = s.marker
        if marker is None or not s.unfinished or marker.size != len(s.file) - 1:
            return s
        others = self.has(Protection.HALF_LINE_OF_ANY_CONTAINER)
        mine = others or marker.container == container
        if not mine or not self.has(Protection.HALF_LINE_REMOVED):
            return s
        return s._replace(file=s.file[:-1], unfinished=False)

    def _reads(self, s: State, who: Who, reader: Reader) -> Iterator[Step]:
        log, again = s.logs[reader.container], reader.opens_again()
        if (
            who == "reader"
            and s.late_line is not None
            and not self.has(Protection.LINES_BY_REQUEST)
        ):
            taken = reader._replace(at="write", line=log[s.late_line], next_line=s.late_line)
            label = f"the {who} takes a line of its earlier request"
            yield Step(label, _with(s._replace(late_line=None), who, taken))
        if reader.errors is not None:
            yield from self._reads_error(s, who, reader)
        elif reader.next_line < len(log):
            read = reader._replace(at="write", line=log[reader.next_line])
            yield Step(f"the {who} gets {read.line}", _with(s, who, read))
        else:
            yield Step(f"the {who} is at the end", _with(s, who, reader._replace(at="done")))
        if s.failures:
            fewer = s._replace(failures=s.failures - 1)
            yield Step("the executor is gone", _with(fewer, who, again))
            if who == "reader" and reader.next_line + 1 < len(log):
                late = fewer._replace(late_line=reader.next_line + 1)
                yield Step(
                    "the reading breaks off, and a line is under way", _with(late, who, again)
                )
            for errors in ERRORS:
                breaking = _with(fewer, who, reader._replace(errors=errors))
                yield Step("the reading breaks off with errors", breaking)

    def _reads_error(self, s: State, who: Who, reader: Reader) -> Iterator[Step]:
        if not reader.errors:
            yield Step("the reading breaks off", _with(s, who, reader.opens_again()))
            return
        line, *rest = reader.errors
        failed = reader._replace(at="write", line=line, errors=tuple(rest))
        yield Step("Podman prints an error into the log", _with(s, who, failed))

    def _begins_write(self, s: State, who: Who, reader: Reader) -> Iterator[Step]:
        begun = s._replace(turn=who)
        if not self.has(Protection.FILE_FIRST):
            begun = self._moved_past(begun, reader)
        label = f"the {who} begins to write {reader.line}"
        yield Step(label, _with(begun, who, reader._replace(at="writing", offset=s.offset)))

    def _writes(self, s: State, who: Who, reader: Reader) -> Iterator[Step]:
        written, memory, position = self._written(s, reader)
        saves = reader._replace(at="save", memory=memory, position=position)
        yield Step(f"{reader.line} is written", _with(written, who, saves))
        if s.failures:
            again = reader.opens_again()
            if not self.has(Protection.OPENED_AGAIN):
                again = reader._replace(at="write")
            fewer = s._replace(failures=s.failures - 1, turn="")
            for label, left in self._cut_off(fewer, reader):
                yield Step(f"the disk fails: {label}", _with(left, who, again))
            whole = written._replace(failures=s.failures - 1, turn="")
            yield Step("the disk fails: after the line", _with(whole, who, again))

    def _cut_off(self, s: State, reader: Reader) -> Iterator[Step]:
        yield Step("before the line", s)
        whole, _, _ = self._written(s, reader)
        if whole.file == s.file:
            return
        if self.has(Protection.MARKER_FIRST):
            s = s._replace(marker=whole.marker)
            yield Step("between the marker and the line", s)
        half = s._replace(file=(*s.file, HALF), unfinished=True)
        yield Step("in the middle of the line", half)

    def _written(self, s: State, reader: Reader) -> tuple[State, Memory, int]:
        memory, line, size = reader.memory, reader.line, len(s.file)
        offset = reader.offset if self.has(Protection.ONE_LOOK_PER_WRITE) else s.offset
        same = memory.marked == offset and self.has(Protection.MARKER_KEPT)
        tail_from = memory.tail_from if same else size
        start = memory.replayed_to if same else None
        if s.archived:
            s = s._replace(problem="nothing is written after the log is archived")
        if start is not None and self.has(Protection.WRITTEN_LINES_SKIPPED):
            for place in range(start, size):
                if s.file[place] == line:
                    return s, Memory(offset, tail_from, place + 1), place
        written = s._replace(
            file=(*s.file, line),
            marker=Marker(reader.container, offset, tail_from, size),
            unfinished=False,
        )
        written = written._replace(written=max(s.written, _kept(written)))
        return written, Memory(offset, tail_from), size

    def _saves(self, s: State, who: Who, reader: Reader) -> Iterator[Step]:
        s = s._replace(turn="" if s.turn == who else s.turn)
        if self.has(Protection.LOOKS_AGAIN) and not _is_read(s, reader):
            yield Step(f"the {who} sees that the session went on", _ended(s, who))
            return
        reads = reader._replace(at="read", next_line=reader.next_line + 1)
        if not self.has(Protection.FILE_FIRST):
            yield Step(f"the {who} reads on", _with(s, who, reads))
            return
        moved = self._moved_past(s, reader)
        if reader.position >= len(s.file) or s.file[reader.position] != reader.line:
            moved = moved._replace(problem="a saved line is at its place in the log")
        yield Step(f"{reader.line} is saved", _with(moved, who, reads))
        if s.failures:
            fewer = s._replace(failures=s.failures - 1)
            yield Step(f"{reader.line} is not saved", _with(fewer, who, reader.opens_again()))

    def _moved_past(self, s: State, reader: Reader) -> State:
        is_event = _is_event(reader.line)
        counts = is_event or not self.has(Protection.ONLY_EVENTS_COUNT)
        return s._replace(
            offset=reader.next_line + 1 if counts else s.offset,
            handled=(*s.handled, reader.line) if is_event else s.handled,
        )

    def _restarts(self, s: State) -> Iterator[Step]:
        ended = s._replace(
            reader=Reader(s.container, "done" if s.archived else "open"),
            old_reader=None,
            turn="",
            late_line=None,
            restarts=s.restarts - 1,
        )
        yield Step("the server restarts", ended)
        if not self.has(Protection.FLUSHED) and s.file:
            lost = ended._replace(file=s.file[:-1], unfinished=False)
            yield Step("the computer loses power, and the last line with it", lost)
        for reader in (s.reader, s.old_reader):
            if reader is None or reader.at != "writing":
                continue
            for label, left in self._cut_off(ended, reader):
                yield Step(f"the server restarts {label}", left)
            if not self.has(Protection.ONE_SERVER):
                late = ended._replace(old_server=reader.line)
                yield Step("the server restarts, and the old one still writes", late)

    def _session(self, s: State) -> Iterator[Step]:
        if not s.ends or s.archived:
            return
        left = s._replace(ends=s.ends - 1)
        if s.container + 1 < len(s.logs) and s.old_reader is None:
            following = s.container + 1
            old = None if s.reader.at == "done" else s.reader
            turn = "old_reader" if s.turn == "reader" else s.turn
            goes_on = left._replace(
                container=following,
                offset=0,
                reader=Reader(following),
                old_reader=old,
                turn=turn,
                late_line=None,
            )
            yield Step("the session goes on in a new container", goes_on)
        if not (s.turn and self.has(Protection.TAKES_TURNS)):
            archived = self._without_half_line(left, s.container)._replace(archived=True)
            yield Step("the session ends, and its log is archived", archived)


def _is_read(s: State, reader: Reader) -> bool:
    return reader.container == s.container and not s.archived


def _with(s: State, who: Who, reader: Reader) -> State:
    if who == "reader":
        return s._replace(reader=reader)
    return s._replace(old_reader=None if reader.at == "done" else reader)


def _ended(s: State, who: Who) -> State:
    return _with(s, who, Reader(s.container, "done"))


def _kept(s: State) -> int:
    return sum(line in s.file for log in s.logs for line in log)


def _in_order(s: State) -> bool:
    place = 0
    known = [line for line in s.file if line not in {HALF, "error"}]
    for log in s.logs[: s.container + 1]:
        kept = tuple(line for line in known if line in log)
        if kept != log[: len(kept)] or tuple(known[place : place + len(kept)]) != kept:
            return False
        place += len(kept)
    return place == len(known)


def broken_guarantees(s: State) -> Iterator[str]:
    if s.problem:
        yield s.problem
    if not _in_order(s):
        yield "no line is written twice or moved"
    if HALF in s.file and (s.archived or not s.unfinished):
        yield "no half line stays in the log"
    if _kept(s) < s.written:
        yield "no written line is lost"
    yield from _broken_events(s)


def _broken_events(s: State) -> Iterator[str]:
    is_over = s.reader.at == "done" and not s.archived
    for number, log in enumerate(s.logs):
        events = tuple(line for line in log if _is_event(line))
        seen = tuple(line for line in s.handled if line in log)
        read_to_end = is_over and number == s.container
        if seen != events[: len(seen)] or (read_to_end and seen != events):
            yield "no event is lost or handled twice"
        if read_to_end and not set(log) <= set(s.file):
            yield "no line of a log that was read to its end is missing"


class Explored(NamedTuple):
    states: int
    broken: dict[str, list[str]]


def logs(first: int, second: int) -> Iterator[tuple[tuple[str, ...], ...]]:
    for kinds in product(("event", "text"), repeat=first + second):
        lines = tuple(f"{kind} {number}" for number, kind in enumerate(kinds))
        yield (lines[:first], lines[first:]) if second else (lines,)


def explore(model: Model, starts: list[State]) -> Explored:
    came_from: dict[State, tuple[State, str] | None] = dict.fromkeys(starts)
    queue = deque(starts)
    broken: dict[str, list[str]] = {}
    while queue:
        state = queue.popleft()
        for guarantee in broken_guarantees(state):
            broken.setdefault(guarantee, _path(came_from, state))
        if broken and model.without is not None:
            break
        for step in model.steps(state):
            if step.state not in came_from:
                came_from[step.state] = (state, step.label)
                queue.append(step.state)
    return Explored(len(came_from), broken)


def _path(came_from: dict[State, tuple[State, str] | None], state: State) -> list[str]:
    labels = [str(state.logs)]
    while (previous := came_from[state]) is not None:
        state, label = previous
        labels.append(label)
    return labels[::-1]
