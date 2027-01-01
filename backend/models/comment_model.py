from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

from every_order import Guarantees, Step

LAST = 2


class Protection(StrEnum):
    LOOKS_FOR_ITS_MARK = "it looks for the mark of its answer before it writes one"
    KNOWS_WHAT_WAS_SENT = "a comment that the agent already has is not open"
    ANSWERS_AFTER_THE_WORK = "it answers only when the work of the agent is on GitHub"
    LOOKS_AFTER_RESOLVING = "it reads the thread once more after it resolved it"
    KEEPS_WHAT_IT_TOLD = "what a new agent was told counts as sent"
    TELLS_A_NEW_AGENT = "a new agent gets the comments that have no answer yet"


class State(NamedTuple):
    written: int = 0
    open: int = 0
    given: int = 0
    answered: int = 0
    marks: tuple[int, ...] = ()
    resolved: bool = False
    counts: int = 0
    row: int = 0
    work: str = "ready"
    knows: int = 0
    answer_without_work: bool = False
    told_twice: bool = False
    read: tuple[int, tuple[int, ...], bool] | None = None
    failures: int = 0
    restarts: int = 0
    losses: int = 1


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step[State]]:
        if s.written < LAST:
            written = s.written + 1
            counts = s.counts if s.resolved else written
            yield Step("you write a comment", s._replace(written=written, counts=counts))
        if s.work == "working" and s.losses:
            kept = s.knows if self.has(Protection.TELLS_A_NEW_AGENT) else 0
            lost = s._replace(knows=kept, losses=0)
            if s.open > s.given and kept:
                lost = lost._replace(given=s.open, open=0)
                if self.has(Protection.KEEPS_WHAT_IT_TOLD):
                    lost = lost._replace(row=s.open, knows=s.open)
            yield Step("the agent is lost", lost)
        if s.restarts:
            yield Step("Nightdokk restarts", s._replace(read=None, restarts=s.restarts - 1))
        yield from self.by_itself(s)

    def by_itself(self, s: State) -> Iterator[Step[State]]:
        if s.work == "ready" and s.open and s.row == 0:
            told = s.open <= s.given
            sent = s._replace(
                work="working", row=s.open, given=s.open, knows=s.open, open=0, told_twice=told
            )
            yield Step("the comments go to the agent", sent)
        if s.work == "working":
            yield Step("the agent hands over", s._replace(work="ready"))
        if s.read is None:
            look = s._replace(read=(s.written, s.marks, s.resolved))
            if self._has_something_to_do(s):
                yield Step("it reads the thread", look)
            return
        if s.failures:
            yield Step("the look fails", s._replace(read=None, failures=s.failures - 1))
        yield from self._act(s)

    def _has_something_to_do(self, s: State) -> bool:
        handled = max((s.given, *s.marks))
        is_new = not s.resolved and s.written > max(handled, s.open)
        waits = not self.has(Protection.ANSWERS_AFTER_THE_WORK) or s.work == "ready"
        return is_new or bool(s.row and waits)

    def _act(self, s: State) -> Iterator[Step[State]]:
        assert s.read is not None
        written, marks, resolved = s.read
        idle = s._replace(read=None)
        handled = max((s.given if self.has(Protection.KNOWS_WHAT_WAS_SENT) else 0, *marks))
        if written > handled and not resolved:
            idle = idle._replace(open=written)
        waits = s.work != "ready" and self.has(Protection.ANSWERS_AFTER_THE_WORK)
        if s.row == 0 or waits:
            yield Step("it saves the open comments", idle)
        elif self._writes(s, marks):
            yield from self._answer(s, idle)
        else:
            yield self._closes(s.read, idle)

    def _writes(self, s: State, marks: tuple[int, ...]) -> bool:
        if s.row not in marks:
            return True
        return not self.has(Protection.LOOKS_FOR_ITS_MARK) and s.marks.count(s.row) == 1

    def _answer(self, s: State, idle: State) -> Iterator[Step[State]]:
        answered = idle._replace(
            marks=(*s.marks, s.row),
            answer_without_work=s.work != "ready" or s.knows < s.row,
        )
        yield Step("it writes the answer", answered)
        if s.failures:
            lost = answered._replace(open=s.open, failures=s.failures - 1)
            yield Step("it writes the answer, and the confirmation is lost", lost)

    def _closes(self, read: tuple[int, tuple[int, ...], bool], idle: State) -> Step[State]:
        written, _, resolved = read
        if not resolved and written == idle.row:
            row = idle.row if self.has(Protection.LOOKS_AFTER_RESOLVING) else 0
            return Step("it resolves the thread", idle._replace(resolved=True, row=row))
        if resolved and written > idle.row:
            return Step("it opens the thread again", idle._replace(resolved=False))
        return Step("the comment is done", idle._replace(row=0))


def broken_guarantees(s: State) -> Iterator[str]:
    if len(set(s.marks)) != len(s.marks):
        yield "an answer was written twice"
    if s.answer_without_work:
        yield "a comment was answered before the agent worked on it"
    if s.told_twice:
        yield "a comment went to the agent again"


def broken_when_nothing_moves(s: State) -> Iterator[str]:
    if s.counts > max((0, *s.marks)):
        yield "a comment gets no answer"
    if s.written and not s.resolved:
        yield "an answered thread stays open"


GUARANTEES = Guarantees(broken_guarantees, broken_when_nothing_moves)
