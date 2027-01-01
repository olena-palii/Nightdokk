from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from itertools import product
from typing import Literal, NamedTuple

HALF = "half a line"
ERRORS = (("error",), ("error", "error"))

type Answer = Literal["done", "lost"]


class Protection(StrEnum):
    ANSWER_FIRST = "the server saves a line only after the executor has written it"
    OPENED_AGAIN = "after a lost answer the log is opened again, and the write is not repeated"
    ANSWERS_BY_ID = "an answer counts only for its own request"
    OLD_WRITES_REFUSED = "a write of an older reading is refused"
    OLD_OPENS_REFUSED = "an older request to open the log is refused"
    ONE_EXECUTOR = "a new executor waits until the old one has ended"
    LOOKS_AGAIN = "the server looks at the session again after the write"
    ARCHIVE_CLOSES = "the archive closes the log for every reading"
    MARKER_FIRST = "the marker is written before the line"
    MARKER_KEPT = "the marker stays until the place in the log moves on"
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


class Reading(NamedTuple):
    container: int
    marked: int | None = None
    tail_from: int = 0
    replayed_to: int | None = None


class Late(NamedTuple):
    line: str
    offset: int
    reading: Reading
    is_older: bool = False
    of_old_executor: bool = False


class State(NamedTuple):
    logs: tuple[tuple[str, ...], ...]
    container: int = 0
    offset: int = 0
    handled: tuple[str, ...] = ()
    file: tuple[str, ...] = ()
    unfinished: bool = False
    marker: Marker | None = None
    reading: Reading | None = None
    at: str = "open"
    next_line: int = 0
    line: str = ""
    position: int = 0
    errors: tuple[str, ...] | None = None
    late: tuple[Late, ...] = ()
    late_answer: int | None = None
    old_reader: tuple[int, int, str] | None = None
    written: int = 0
    archived: bool = False
    problem: str = ""
    failures: int = 0
    server_restarts: int = 0
    ends: int = 0


class Step(NamedTuple):
    label: str
    state: State


def _is_event(line: str) -> bool:
    return line.startswith("event")


def _with_older_calls(s: State, *, of_old_executor: bool) -> State:
    return s._replace(
        late=tuple(
            late._replace(is_older=late.is_older or late.of_old_executor == of_old_executor)
            for late in s.late
        )
    )


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._lands(s)
        yield from self._session(s)
        yield from self._stops(s)
        yield from self._old_reader(s)
        match s.at:
            case "open":
                yield from self._opens(s)
            case "read":
                yield from self._reads(s)
            case "write":
                yield from self._writes(s)
            case "save":
                yield from self._saves(s)
            case _:
                return

    def _must_wait(self, s: State) -> bool:
        old = any(late.of_old_executor for late in s.late)
        return old and self.has(Protection.ONE_EXECUTOR)

    def _opens(self, s: State) -> Iterator[Step]:
        if self._must_wait(s):
            return
        opened = _with_older_calls(self._opened(s, s.container, s.offset), of_old_executor=False)
        reads = opened._replace(at="read", next_line=s.offset)
        yield Step("the log is opened", reads)
        if s.failures:
            fewer = s.failures - 1
            yield Step("the log is opened, but the answer is lost", opened._replace(failures=fewer))
            late = Late("", s.offset, Reading(s.container))
            slow = s._replace(late=(*s.late, late), failures=fewer)
            yield Step("the log is opened late", slow)

    def _opened(self, s: State, container: int, offset: int) -> State:
        s = self._without_half_line(s, container)
        marker, reading = s.marker, Reading(container)
        if marker is not None and (marker.container, marker.offset) == (container, offset):
            reading = Reading(container, offset, marker.tail_from, marker.tail_from)
            if not self.has(Protection.TAIL_KEPT):
                s = s._replace(file=s.file[: marker.tail_from])
        else:
            marker = None
        return s._replace(marker=marker, reading=reading)

    def _without_half_line(self, s: State, container: int) -> State:
        marker = s.marker
        known = marker is not None and marker.size == len(s.file) - 1
        others = self.has(Protection.HALF_LINE_OF_ANY_CONTAINER)
        mine = marker is not None and (others or marker.container == container)
        if not (s.unfinished and known and mine and self.has(Protection.HALF_LINE_REMOVED)):
            return s
        return s._replace(file=s.file[:-1], unfinished=False)

    def _reads(self, s: State) -> Iterator[Step]:
        again = s._replace(at="open", errors=None)
        if s.errors is not None:
            if s.errors:
                line, *rest = s.errors
                failed = s._replace(at="write", line=line, errors=tuple(rest))
                yield Step("Podman prints an error into the log", failed)
            else:
                yield Step("the reading breaks off", again)
            return
        log = s.logs[s.container]
        if s.next_line < len(log):
            read = s._replace(at="write", line=log[s.next_line])
            yield Step(f"the server gets {log[s.next_line]}", read)
        else:
            yield Step("the log is read to its end", s._replace(at="done"))
        if s.failures:
            fewer = s.failures - 1
            yield Step("the reading breaks off", again._replace(failures=fewer))
            for errors in ERRORS:
                breaking = s._replace(errors=errors, failures=fewer)
                yield Step("the reading breaks off with errors", breaking)

    def _writes(self, s: State) -> Iterator[Step]:
        again = self._after_lost_write(s)
        if s.late_answer is not None and not self.has(Protection.ANSWERS_BY_ID):
            taken = self._sent(s)._replace(at="save", position=s.late_answer, late_answer=None)
            yield Step("an old answer is taken for this write", taken)
        if s.reading is None:
            opens = s._replace(at="open", errors=None)
            yield Step("the executor knows no such reading, and refuses", opens)
            return
        if not self.has(Protection.ANSWER_FIRST):
            yield Step("the server does not wait for the write", self._sent(s)._replace(at="save"))
        written, position = self._written(s, s.reading, s.offset, s.line)
        answered = written._replace(at="save", position=position)
        yield Step(f"{s.line} is written", answered)
        if s.failures:
            fewer = s.failures - 1
            lost = written._replace(at=again.at, errors=again.errors, failures=fewer)
            yield Step(f"{s.line} is written, but the answer is lost", lost)
            slow = self._sent(again)._replace(failures=fewer)
            yield Step("the server waits no longer, and the write goes on", slow)
            sent = Late(s.line, s.offset, s.reading)
            yield from self._ends_within_a_write(again._replace(failures=fewer), sent)

    def _after_lost_write(self, s: State) -> State:
        if self.has(Protection.OPENED_AGAIN):
            return s._replace(at="open", errors=None)
        return s

    def _sent(self, s: State) -> State:
        if s.reading is None:
            return s
        return s._replace(late=(*s.late, Late(s.line, s.offset, s.reading)))

    def _ends_within_a_write(self, s: State, late: Late) -> Iterator[Step]:
        others = tuple(late for late in s.late if late.of_old_executor)
        ended = s._replace(reading=None, late=others, late_answer=None)
        yield Step("the executor ends before the write", ended)
        whole, _ = self._written(s, late.reading, late.offset, late.line)
        if whole.file == s.file:
            return
        if self.has(Protection.MARKER_FIRST):
            marked = ended._replace(marker=whole.marker)
            yield Step("the executor ends between the marker and the line", marked)
        else:
            marked = ended
        half = marked._replace(file=(*s.file, HALF), unfinished=True)
        yield Step("the executor ends in the middle of the line", half)

    def _written(self, s: State, reading: Reading, offset: int, line: str) -> tuple[State, int]:
        same = reading.marked == offset and self.has(Protection.MARKER_KEPT)
        tail_from = reading.tail_from if same else len(s.file)
        start = reading.replayed_to if same else None
        if s.archived:
            s = s._replace(problem="nothing is written after the log is archived")
        if start is not None and self.has(Protection.WRITTEN_LINES_SKIPPED):
            for place in range(start, len(s.file)):
                if s.file[place] == line:
                    found = Reading(reading.container, offset, tail_from, place + 1)
                    return s._replace(reading=found), place
        size = len(s.file)
        marker = Marker(reading.container, offset, tail_from, size)
        count = sum(known in s.file for known in s.logs[s.container])
        written = s._replace(
            file=(*s.file, line),
            marker=marker,
            unfinished=False,
            reading=Reading(reading.container, offset, tail_from),
        )
        if line in s.logs[s.container] and line not in s.file:
            written = written._replace(written=max(s.written, count + 1))
        return written, size

    def _saves(self, s: State) -> Iterator[Step]:
        yield Step(f"{s.line} is saved", self._saved(s, s.next_line, s.line, s.position))
        if s.failures:
            again = s._replace(at="open", errors=None, failures=s.failures - 1)
            yield Step(f"{s.line} is not saved", again)

    def _saved(self, s: State, index: int, line: str, position: int) -> State:
        counts = _is_event(line) or not self.has(Protection.ONLY_EVENTS_COUNT)
        missing = position >= len(s.file) or s.file[position] != line
        return s._replace(
            at="read",
            next_line=index + 1,
            offset=index + 1 if counts else s.offset,
            handled=(*s.handled, line) if _is_event(line) else s.handled,
            problem="a saved line is at its place in the log" if missing else s.problem,
        )

    def _old_reader(self, s: State) -> Iterator[Step]:
        if s.old_reader is None:
            return
        rests = s._replace(old_reader=None)
        if self.has(Protection.LOOKS_AGAIN):
            yield Step("the old reader sees that the session went on", rests)
            return
        index, position, line = s.old_reader
        saved = self._saved(rests, index, line, position)
        yield Step("the old reader saves its line", saved._replace(at=s.at, next_line=s.next_line))

    def _lands(self, s: State) -> Iterator[Step]:
        for place, late in enumerate(s.late):
            fewer = s._replace(late=(*s.late[:place], *s.late[place + 1 :]))
            what = f"the late write of {late.line}" if late.line else "the late opening"
            yield Step(f"{what} never happens", fewer)
            if late.is_older and self._refuses(late):
                continue
            yield Step(f"{what} happens", self._landed(fewer, late))
            if late.of_old_executor and late.line and s.failures:
                left = fewer._replace(failures=s.failures - 1)
                for step in self._ends_within_a_write(left, late):
                    others = tuple(other for other in s.late if not other.of_old_executor)
                    kept = step.state._replace(reading=s.reading, late=others)
                    yield Step(f"the old executor: {step.label}", kept)

    def _refuses(self, late: Late) -> bool:
        if late.line:
            return self.has(Protection.OLD_WRITES_REFUSED)
        return self.has(Protection.OLD_OPENS_REFUSED)

    def _landed(self, s: State, late: Late) -> State:
        if not late.line:
            opened = self._opened(s, late.reading.container, late.offset)
            opened = _with_older_calls(opened, of_old_executor=late.of_old_executor)
            return opened._replace(reading=s.reading) if late.of_old_executor else opened
        written, position = self._written(s, late.reading, late.offset, late.line)
        if late.of_old_executor or late.is_older:
            return written._replace(reading=s.reading)
        return written._replace(late_answer=position)

    def _stops(self, s: State) -> Iterator[Step]:
        late = tuple(late._replace(of_old_executor=True) for late in s.late)
        ended = s._replace(reading=None, late=late, late_answer=None)
        if s.failures and s.reading is not None:
            yield Step("the executor ends", ended._replace(failures=s.failures - 1))
        if s.server_restarts and not s.archived:
            sent = self._sent(s) if s.at == "write" else s
            old = tuple(late._replace(of_old_executor=True) for late in sent.late)
            restarted = ended._replace(
                at="open",
                errors=None,
                old_reader=None,
                late=old,
                server_restarts=s.server_restarts - 1,
            )
            yield Step("the server restarts", restarted)

    def _session(self, s: State) -> Iterator[Step]:
        if not s.ends or s.archived:
            return
        left = self._sent(s) if s.at == "write" else s
        reader = (s.next_line, s.position, s.line) if s.at == "save" else None
        left = left._replace(ends=s.ends - 1, old_reader=reader, errors=None)
        if s.container + 1 < len(s.logs):
            following = left._replace(container=s.container + 1, offset=0, at="open", written=0)
            yield Step("the session goes on in a new container", following)
        if not self._must_wait(s):
            closed = self._without_half_line(left, s.container)
            if self.has(Protection.ARCHIVE_CLOSES):
                closed = _with_older_calls(closed, of_old_executor=False)._replace(reading=None)
            archived = closed._replace(at="done", archived=True, old_reader=None)
            yield Step("the session ends, and its log is archived", archived)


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
    kept = sum(line in s.file for line in s.logs[s.container])
    if kept < s.written:
        yield "no written line is lost"
    for number, log in enumerate(s.logs):
        events = tuple(line for line in log if _is_event(line))
        seen = tuple(line for line in s.handled if line in log)
        is_over = s.at == "done" and not s.archived and number == s.container
        if seen != events[: len(seen)] or (is_over and seen != events):
            yield "no event is lost or handled twice"
        if is_over and not set(log) <= set(s.file):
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
