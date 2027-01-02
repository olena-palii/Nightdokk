from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

from every_order import Step

LINES = ("same", "same", "last")
HALF = "half a line"


class Protection(StrEnum):
    STILL_RUNS = "live lines count only if the container still ran after they were read"
    REST_READ = "after the live reading, the rest of the log is read"
    END_ASKED = "the end of the container is asked for, next to the live reading"
    END_AWAITED = "the rest is read only after the container has ended"
    LINES_COUNTED = "the lines that were read are skipped by their number, not by their text"
    HALF_HELD_BACK = "a line that is not whole yet is not handed on"
    FROM_SAVED_PLACE = "after a break, the reading goes on behind the last saved line"
    LOSS_NOTICED = "a log that has fewer lines than were read from it is an error"


class State(NamedTuple):
    log: tuple[str, ...] = ()
    has_ended: bool = False
    at: str = "closed"
    handed_over: int = 0
    pipe: tuple[str, ...] = ()
    has_half: bool = False
    held: tuple[str, ...] = ()
    is_live: bool = False
    end_is_known: bool = False
    after: int = 0
    read: int = 0
    rest: tuple[str, ...] = ()
    saved: tuple[str, ...] = ()
    never_ends_live: bool = False
    failures: int = 0
    early_ends: int = 0
    losses: int = 0


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def by_itself(self, s: State) -> Iterator[Step[State]]:
        if len(s.log) < len(LINES) and not s.has_ended:
            yield Step("the container prints a line", s._replace(log=LINES[: len(s.log) + 1]))
        elif not s.has_ended:
            yield Step("the container ends", s._replace(has_ended=True))
        match s.at:
            case "closed":
                yield self._opens(s)
            case "live":
                yield from self._reads_live(s)
            case "rest":
                yield self._reads_rest(s)
            case _:
                return

    def steps(self, s: State) -> Iterator[Step[State]]:
        yield from self.by_itself(s)
        if s.at in {"live", "rest"} and s.failures:
            broken = s._replace(at="closed", failures=s.failures - 1)
            yield Step("the reading breaks off", broken)
        if s.is_live and s.early_ends:
            early = s._replace(is_live=False, early_ends=s.early_ends - 1)
            yield Step("the live reading ends, but the container works on", early)
        was_read = 0 < len(s.log) <= max(s.read, s.after)
        if s.losses and s.at == "live" and s.has_ended and was_read:
            shorter = s._replace(log=s.log[:-1], losses=s.losses - 1)
            yield Step("the log loses a line that was read", shorter)

    def _opens(self, s: State) -> Step[State]:
        after = len(s.saved) if self.has(Protection.FROM_SAVED_PLACE) else 0
        opened = State(
            log=s.log,
            has_ended=s.has_ended,
            at="live",
            is_live=True,
            after=after,
            saved=s.saved,
            never_ends_live=s.never_ends_live,
            failures=s.failures,
            early_ends=s.early_ends,
            losses=s.losses,
        )
        return Step("the reading begins", opened)

    def _reads_live(self, s: State) -> Iterator[Step[State]]:
        if s.is_live and not s.pipe and s.handed_over < len(s.log):
            yield from self._hands_over(s)
        if s.pipe:
            taken = s._replace(pipe=(), held=(*s.held, *s.pipe))
            yield Step("the reader takes what Podman handed over", taken)
        if s.held:
            yield self._decides(s)
        if s.is_live and s.has_ended and not s.never_ends_live:
            yield Step("the live reading ends with the container", s._replace(is_live=False))
        if self.has(Protection.END_ASKED) and s.has_ended and not s.end_is_known:
            yield Step("the end of the container is known", s._replace(end_is_known=True))
        if s.is_live and s.end_is_known:
            yield Step("the live reading is stopped", s._replace(is_live=False))
        if not s.is_live and not s.pipe and not s.held:
            yield from self._goes_on(s)

    def _hands_over(self, s: State) -> Iterator[Step[State]]:
        following = s._replace(handed_over=s.handed_over + 1, has_half=False)
        line = s.log[s.handed_over]
        yield Step("Podman hands a line over", following._replace(pipe=(line,)))
        if not s.has_half:
            yield Step("Podman hands half a line over", s._replace(pipe=(HALF,), has_half=True))
        if s.has_ended:
            yield Step("Podman drops a line after the end", following)

    def _decides(self, s: State) -> Step[State]:
        decided = s._replace(held=())
        if s.has_ended and self.has(Protection.STILL_RUNS):
            stopped = decided._replace(is_live=False, pipe=())
            return Step("the container has ended, so the lines do not count", stopped)
        read, saved = s.read, s.saved
        for line in s.held:
            if line == HALF and self.has(Protection.HALF_HELD_BACK):
                continue
            read += 1
            saved = (*saved, line) if read > s.after else saved
        return Step("the container still runs", decided._replace(read=read, saved=saved))

    def _goes_on(self, s: State) -> Iterator[Step[State]]:
        if not self.has(Protection.REST_READ):
            yield Step("the reading is over", s._replace(at="done"))
            return
        waits = self.has(Protection.END_ASKED) and self.has(Protection.END_AWAITED)
        if waits and not s.end_is_known:
            return
        read = max(s.read, s.after)
        if len(s.log) < read and self.has(Protection.LOSS_NOTICED):
            yield Step("lines are missing in the log", s._replace(at="loss noticed"))
            return
        rest = s.log[read:]
        if not self.has(Protection.LINES_COUNTED):
            rest = tuple(line for line in s.log if line not in s.saved)
        yield Step("the whole log is read once more", s._replace(at="rest", rest=rest))

    def _reads_rest(self, s: State) -> Step[State]:
        if not s.rest:
            return Step("the reading is over", s._replace(at="done"))
        line, *others = s.rest
        saved = s._replace(rest=tuple(others), saved=(*s.saved, line))
        return Step("a line of the rest is saved", saved)


def always(s: State) -> Iterator[str]:
    if s.saved != LINES[: len(s.saved)]:
        yield "every line is saved once, whole and in order"
    if s.at == "done" and not s.has_ended:
        yield "the reading is over only after the container has ended"


def in_the_end(s: State) -> Iterator[str]:
    if s.at not in {"done", "loss noticed"}:
        yield "the reading comes to an end"
    if s.at == "done" and s.saved != LINES:
        yield "no line is missing, or Nightdokk says so"
    if s.at == "done" and len(s.log) < len(s.saved):
        yield "a log that became shorter is noticed"
