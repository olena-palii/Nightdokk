from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

from every_order import Step

PRINTED = (("out", "same"), ("err", "warning"), ("out", "same"), ("out", "last"))
DAMAGED = "a part of a line"


class Protection(StrEnum):
    END_INTERRUPTS = "the end of the container interrupts a question without an answer"
    OUTPUTS_APART = "the two outputs of a container are read apart"
    OLD_ONES_TOGETHER = "a container from before the update is read and counted as before"
    STILL_RUNS = "live lines count only if Podman says afterwards that the container still runs"
    ASKED_AFTERWARDS = "Podman is asked only after the batch is complete"
    REST_READ = "after the live reading, the whole log is read once more"
    END_ASKED = "the end of the container is asked for, next to the live reading"
    END_AWAITED = "the whole log is read only after the container has ended"
    LINES_COUNTED = "the lines that were read are skipped by their number, not by their text"
    PARTS_HELD_BACK = "a line that is not whole yet is not handed on"
    FROM_SAVED_PLACE = "after a break, the reading goes on behind the last saved line"
    COMPARED = "the lines that were read live are compared with the whole log"
    NOT_REMOVED_EARLY = "only a container whose session is over is removed"


class State(NamedTuple):
    is_old: bool = False
    log: tuple[tuple[str, str], ...] = ()
    has_ended: bool = False
    end_is_recorded: bool = False
    is_over: bool = False
    is_removed: bool = False
    at: str = "closed"
    handed_over: int = 0
    pipe: tuple[str, ...] = ()
    has_part: bool = False
    held: tuple[str, ...] = ()
    answer: bool | None = None
    is_live: bool = False
    end_is_known: bool = False
    after: int = 0
    live: tuple[str, ...] = ()
    rest: tuple[str, ...] = ()
    saved: tuple[str, ...] = ()
    never_ends_live: bool = False
    never_answers: bool = False
    has_slipped: bool = False
    breaks: int = 0
    slips: int = 0
    cancels: int = 0
    early_ends: int = 0


def whole(s: State, lines: tuple[tuple[str, str], ...], *, apart: bool) -> tuple[str, ...]:
    if not apart:
        return tuple(text for _, text in lines)
    ordered = sorted(lines, key=lambda line: line[0] == "err")
    return tuple(text for _, text in ordered)


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def is_apart(self, s: State) -> bool:
        if s.is_old:
            return not self.has(Protection.OLD_ONES_TOGETHER)
        return self.has(Protection.OUTPUTS_APART)

    def _log(self, s: State) -> tuple[str, ...]:
        return whole(s, s.log, apart=self.is_apart(s))

    def _live_log(self, s: State) -> tuple[str, ...]:
        if not self.is_apart(s):
            return tuple(text for _, text in s.log)
        return tuple(text for output, text in s.log if output == "out")

    def by_itself(self, s: State) -> Iterator[Step[State]]:
        yield from self._container(s)
        if s.is_over and s.at in {"closed", "live", "rest"}:
            yield Step("the reading stops, because the session is over", s._replace(at="stopped"))
            return
        if s.is_removed and s.at in {"closed", "live", "rest"}:
            yield Step("there is no such container", s._replace(at="container gone"))
            return
        match s.at:
            case "closed":
                yield self._opens(s)
            case "live":
                yield from self._reads_live(s)
            case "rest":
                yield self._reads_rest(s)
            case _:
                return

    def _container(self, s: State) -> Iterator[Step[State]]:
        if len(s.log) < len(PRINTED) and not s.has_ended:
            printed = PRINTED[: len(s.log) + 1]
            yield Step("the container prints a line", s._replace(log=printed))
        elif not s.has_ended:
            yield Step("the container ends", s._replace(has_ended=True))
        elif not s.end_is_recorded:
            yield Step("Podman records the end", s._replace(end_is_recorded=True))

    def steps(self, s: State) -> Iterator[Step[State]]:
        yield from self.by_itself(s)
        if s.at in {"live", "rest"} and s.breaks:
            broken = s._replace(at="closed", breaks=s.breaks - 1)
            yield Step("a command fails or hangs, or Nightdokk restarts", broken)
        if s.at == "live" and s.slips and s.is_live and s.handed_over < len(self._live_log(s)):
            slipped = s._replace(handed_over=s.handed_over + 1, slips=s.slips - 1, has_slipped=True)
            yield Step("Podman drops a line of a container that runs", slipped)
        if s.is_live and s.early_ends and not s.has_ended:
            early = s._replace(is_live=False, early_ends=s.early_ends - 1)
            yield Step("the live reading ends, but the container works on", early)
        if s.cancels and not s.is_over:
            yield Step("the session is cancelled", s._replace(is_over=True, cancels=0))
        may_go = s.is_over or not self.has(Protection.NOT_REMOVED_EARLY)
        if may_go and s.end_is_recorded and not s.is_removed and s.at != "done":
            yield Step("the container is removed", s._replace(is_removed=True))

    def _opens(self, s: State) -> Step[State]:
        after = len(s.saved) if self.has(Protection.FROM_SAVED_PLACE) else 0
        opened = State()._replace(
            is_old=s.is_old,
            log=s.log,
            has_ended=s.has_ended,
            end_is_recorded=s.end_is_recorded,
            at="live",
            is_live=True,
            after=after,
            saved=s.saved,
            never_ends_live=s.never_ends_live,
            never_answers=s.never_answers,
            has_slipped=s.has_slipped,
            breaks=s.breaks,
            slips=s.slips,
            cancels=s.cancels,
            early_ends=s.early_ends,
        )
        return Step("the reading begins", opened)

    def _reads_live(self, s: State) -> Iterator[Step[State]]:
        if s.is_live and not s.pipe and s.handed_over < len(self._live_log(s)):
            yield from self._hands_over(s)
        if s.pipe and s.answer is None:
            taken = s._replace(pipe=(), held=(*s.held, *s.pipe))
            yield Step("the reader takes what Podman handed over", taken)
        yield from self._asks(s)
        if s.is_live and s.end_is_recorded and not s.never_ends_live:
            yield Step("the live reading ends with the container", s._replace(is_live=False))
        if self.has(Protection.END_ASKED) and s.end_is_recorded and not s.end_is_known:
            yield Step("the end of the container is known", s._replace(end_is_known=True))
        if s.is_live and s.end_is_known:
            yield Step("the live reading is stopped", s._replace(is_live=False))
        if not s.is_live and not s.pipe and not s.held:
            yield from self._goes_on(s)

    def _hands_over(self, s: State) -> Iterator[Step[State]]:
        following = s._replace(handed_over=s.handed_over + 1, has_part=False)
        line = self._live_log(s)[s.handed_over]
        yield Step("Podman hands a line over", following._replace(pipe=(line,)))
        if not s.has_part:
            part = s._replace(pipe=(DAMAGED,), has_part=True)
            yield Step("Podman hands a part of a line over", part)
        if s.end_is_recorded:
            yield Step("Podman drops a line after the end", following)
        if not s.is_old and not self.is_apart(s):
            torn = following._replace(pipe=(f"torn {line}",))
            yield Step("the other output tears the line", torn)

    def _asks(self, s: State) -> Iterator[Step[State]]:
        if s.held and s.answer is not None:
            yield self._decides(s, still_runs=s.answer)
        elif not self.has(Protection.ASKED_AFTERWARDS):
            yield from self._asks_too_early(s)
        elif s.held:
            yield from self._asks_afterwards(s)

    def _asks_too_early(self, s: State) -> Iterator[Step[State]]:
        if s.answer is None:
            yield Step("Podman is asked before the batch", s._replace(answer=not s.end_is_recorded))
        elif s.pipe:
            taken = s._replace(pipe=(), held=s.pipe)
            yield Step("the reader takes a batch after the answer", taken)

    def _asks_afterwards(self, s: State) -> Iterator[Step[State]]:
        if not s.never_answers:
            asked = s._replace(answer=not s.end_is_recorded)
            yield Step("Podman says whether the container runs", asked)
        if s.end_is_known and self.has(Protection.END_INTERRUPTS):
            thrown_away = s._replace(held=(), pipe=(), is_live=False)
            yield Step("the end interrupts the question", thrown_away)

    def _decides(self, s: State, *, still_runs: bool) -> Step[State]:
        decided = s._replace(held=(), answer=None)
        if not still_runs and self.has(Protection.STILL_RUNS):
            stopped = decided._replace(is_live=False, pipe=())
            return Step("the container has ended, so the lines do not count", stopped)
        live, saved = s.live, s.saved
        for line in s.held:
            if line == DAMAGED and self.has(Protection.PARTS_HELD_BACK):
                continue
            live = (*live, line)
            saved = (*saved, line) if len(live) > s.after else saved
        return Step("the container still ran, so its lines are saved", _with(decided, live, saved))

    def _goes_on(self, s: State) -> Iterator[Step[State]]:
        if not self.has(Protection.REST_READ):
            yield Step("the reading is over", s._replace(at="done"))
            return
        waits = self.has(Protection.END_ASKED) and self.has(Protection.END_AWAITED)
        if waits and not s.end_is_known:
            if not s.has_ended:
                yield Step("the end does not come in time", s._replace(at="closed"))
            return
        log = self._log(s)
        read = max(len(s.live), s.after)
        is_same = log[: len(s.live)] == s.live and len(log) >= read
        if not is_same and self.has(Protection.COMPARED):
            yield Step("the whole log is another one", s._replace(at="loss noticed"))
            return
        rest = log[read:]
        if not self.has(Protection.LINES_COUNTED):
            rest = tuple(line for line in log if line not in s.saved)
        yield Step("the whole log is read once more", s._replace(at="rest", rest=rest))

    def _reads_rest(self, s: State) -> Step[State]:
        if not s.rest:
            return Step("the reading is over", s._replace(at="done"))
        line, *others = s.rest
        saved = s._replace(rest=tuple(others), saved=(*s.saved, line))
        return Step("a line of the rest is saved", saved)


def _with(s: State, live: tuple[str, ...], saved: tuple[str, ...]) -> State:
    return s._replace(live=live, saved=saved)


def _expected(s: State) -> tuple[str, ...]:
    return whole(s, PRINTED, apart=not s.is_old)


def always(s: State) -> Iterator[str]:
    if s.saved != _expected(s)[: len(s.saved)] and not s.has_slipped:
        yield "every line is saved once, whole and in order"
    if s.at == "done" and not s.has_ended:
        yield "the reading is over only after the container has ended"
    if s.at == "container gone" and not s.is_over:
        yield "no container is removed before its last line is read"


def in_the_end(s: State) -> Iterator[str]:
    if s.at not in {"done", "loss noticed", "stopped", "container gone"}:
        yield "the reading comes to an end"
    if s.at == "done" and s.saved != _expected(s):
        yield "no line is missing, or Nightdokk says so"
