from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

OVER = frozenset({"completed", "cancelled"})


class Protection(StrEnum):
    TAKES_TURNS = "a cancel and the tick take turns"
    ENDS_TOGETHER = "the end of the run and the archive of its session are saved together"
    STOPS_CHECKS = "the tick stops the checks of a run that is over"
    STOPS_AGAIN = "a stop that failed is tried again"
    SHOWS_THE_STOP = "a session that waited and is being archived counts as being stopped"


class State(NamedTuple):
    run: str = "queued"
    agent: str = "none"
    session_waits: bool = False
    archive: str = "none"
    tick: str = "idle"
    cancel: str = "idle"
    checks: str = "none"
    stop_tried: bool = False
    was_cancelled: bool = False
    stop_failures: int = 0
    save_failures: int = 0
    restarts: int = 0


class Step(NamedTuple):
    label: str
    state: State


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._user(s)
        yield from self._ticks(s)
        yield from self._agent(s)
        yield from self._checks(s)
        if s.restarts:
            calm = s._replace(tick="idle", cancel="idle", restarts=s.restarts - 1)
            checks = "none" if s.checks != "passed" else "passed"
            agent = "asking" if s.agent == "launching" else s.agent
            restarted = calm._replace(checks=checks, agent=agent, stop_tried=False)
            yield Step("Nightdokk restarts", restarted)

    def shows_the_stop(self, s: State) -> bool:
        seen = not s.session_waits or self.has(Protection.SHOWS_THE_STOP)
        return s.archive == "saved" and seen

    def _free(self, s: State) -> bool:
        return (s.tick, s.cancel) == ("idle", "idle") or not self.has(Protection.TAKES_TURNS)

    def _user(self, s: State) -> Iterator[Step]:
        if s.cancel == "idle" and s.run not in OVER and self._free(s):
            yield Step("a cancel reads the run", s._replace(cancel="save"))
        if s.cancel == "save":
            ended = s._replace(run="cancelled", was_cancelled=True, cancel="archive")
            if self.has(Protection.ENDS_TOGETHER):
                ended = _archived(ended)
            yield Step("the cancel is saved", ended)
            if s.save_failures:
                fewer = s.save_failures - 1
                yield Step("it is not saved", s._replace(cancel="idle", save_failures=fewer))
        if s.cancel == "archive":
            yield Step("the session is archived", _archived(s))

    def _ticks(self, s: State) -> Iterator[Step]:
        if s.tick == "idle" and s.run not in OVER and self._free(s):
            for move in _moves(s):
                yield Step(f"the tick reads the run: {move}", s._replace(tick=move))
        done = s._replace(tick="idle")
        match s.tick:
            case "start":
                started = done._replace(run="running", agent="working")
                yield Step("the tick starts the agent", started)
            case "ask":
                yield Step("the tick asks for approval", done._replace(run="waiting"))
            case "complete":
                yield Step("the tick completes the run", _archived(done._replace(run="completed")))
            case "fail":
                yield Step("the tick fails the run", done._replace(run="failed"))
            case _:
                return

    def _agent(self, s: State) -> Iterator[Step]:
        if s.agent == "working":
            yield Step("the agent finishes", s._replace(agent="done"))
            yield Step("the agent fails", s._replace(agent="failed"))
            if s.archive == "none":
                yield Step("the agent asks", s._replace(agent="asking", session_waits=True))
        if s.agent == "asking" and s.archive == "none":
            yield Step("you answer, and its container starts", s._replace(agent="launching"))
        if s.agent == "launching":
            waits = s.archive != "none"
            yield Step("its container runs", s._replace(agent="working", session_waits=waits))
        if s.archive == "saved" and s.agent != "launching":
            agent = "stopped" if s.agent in {"working", "asking"} else s.agent
            yield Step("the archive is carried out", s._replace(agent=agent, archive="done"))

    def _checks(self, s: State) -> Iterator[Step]:
        if s.run == "running" and s.agent == "done" and s.checks == "none":
            yield Step("the checks begin", s._replace(checks="cloning"))
        if s.checks == "cloning":
            needed = "skipped" if s.run in OVER else "starting"
            yield Step("the checks look again whether they are needed", s._replace(checks=needed))
        if s.checks == "starting":
            yield Step("the check container starts", s._replace(checks="hanging"))
        if s.checks != "hanging":
            return
        if s.run not in OVER:
            yield Step("the checks pass", s._replace(checks="passed"))
        elif self.has(Protection.STOPS_CHECKS) and not (
            s.stop_tried and not self.has(Protection.STOPS_AGAIN)
        ):
            yield Step("the tick stops the checks", s._replace(checks="stopped"))
            if s.stop_failures:
                fewer = s._replace(stop_tried=True, stop_failures=s.stop_failures - 1)
                yield Step("the checks do not stop", fewer)


def _archived(s: State) -> State:
    return s._replace(archive="saved" if s.agent != "none" else "none", cancel="idle")


def _moves(s: State) -> Iterator[str]:
    if s.run == "queued":
        yield "start"
    if s.run == "running" and s.agent == "failed":
        yield "fail"
    if s.run == "running" and s.agent == "done" and s.checks == "passed":
        yield "ask"
    if s.run == "waiting":
        yield "complete"


def broken_guarantees(model: Model, s: State) -> Iterator[str]:
    if s.was_cancelled and s.run != "cancelled":
        yield "a cancelled run did not stay cancelled"
    runs = s.agent in {"working", "launching"}
    if s.run == "cancelled" and runs and not model.shows_the_stop(s):
        yield "a cancelled run looked finished while its agent could run"


def broken_at_the_end(s: State) -> Iterator[str]:
    if s.run in OVER and s.agent == "working":
        yield "the agent of a run that is over works for ever"
    if s.run in OVER and s.agent != "none" and s.archive != "done":
        yield "the session of a run that is over stays open"
    if s.run in OVER and s.checks == "hanging":
        yield "the checks of a run that is over hold up all others"


class Explored(NamedTuple):
    states: int
    broken: set[str]


def explore(model: Model, start: State) -> Explored:
    seen, waiting, broken = {start}, deque([start]), set[str]()
    while waiting:
        state = waiting.popleft()
        broken.update(broken_guarantees(model, state))
        following = [step.state for step in model.steps(state)]
        if not following:
            broken.update(broken_at_the_end(state))
        for state in following:
            if state not in seen:
                seen.add(state)
                waiting.append(state)
    return Explored(len(seen), broken)
