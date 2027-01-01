from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

PLACES = 2
WAIT = 2


class Protection(StrEnum):
    STORED = "what an agent showed is stored, not worked out from its session"
    SAVED_WITH_THE_LINE = "it is saved together with the line of output that shows it"
    NEWEST_START_WINS = "an agent that started earlier never overrules a later one"
    TRY_WAITS = "a try makes the next one wait, however it ends"
    TRY_SAVED_FIRST = "the try is saved before its agent starts"
    WAIT_ENDS = "the wait ends by itself"


class Agent(NamedTuple):
    start: int
    is_known: bool
    shown: str = ""


class Known(NamedTuple):
    start: int = 0
    works: bool = True
    wait: int = 0

    def told(self, start: int, *, works: bool) -> "Known":
        return Known(start, works, 0 if works else WAIT)

    def waited(self) -> "Known":
        return self._replace(wait=max(self.wait - 1, 0))


class State(NamedTuple):
    queue: int = 3
    signed_in: bool = True
    agents: tuple[Agent, ...] = ()
    starts: int = 0
    stored: Known = Known()
    truth: Known = Known()
    starting: str = ""
    unsaved: tuple[int, bool] | None = None
    early: bool = False
    singles: int = 0
    sign_outs: int = 0
    crashes: int = 0


class Step(NamedTuple):
    label: str
    state: State


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._queue(s)
        yield from self._single(s)
        yield from self._agents(s)
        yield from self._world(s)

    def _queue(self, s: State) -> Iterator[Step]:
        if s.starting == "decided":
            yield Step("the agent of a queued run starts", self._started(s))
            lost = s._replace(starting="", queue=s.queue - 1)
            yield Step("the start fails, and its run with it", lost)
            return
        if s.starting == "unsaved":
            yield Step("the try is saved late", self._with_try(s)._replace(starting=""))
            return
        is_held = not s.stored.works and s.stored.wait > 0
        if not s.queue or len(s.agents) >= PLACES or is_held:
            return
        decided = s._replace(starting="decided", early=not s.truth.works and s.truth.wait > 0)
        if not s.truth.works:
            decided = decided._replace(truth=s.truth._replace(wait=WAIT))
        if self.has(Protection.TRY_SAVED_FIRST):
            decided = self._with_try(decided)
        yield Step("a queued run may start", decided)

    def _with_try(self, s: State) -> State:
        if s.stored.works or not self.has(Protection.TRY_WAITS):
            return s
        return s._replace(stored=s.stored._replace(wait=WAIT))

    def _started(self, s: State) -> State:
        late = "" if self.has(Protection.TRY_SAVED_FIRST) else "unsaved"
        return self._with_agent(s)._replace(queue=s.queue - 1, starting=late)

    def _with_agent(self, s: State) -> State:
        agent = Agent(s.starts + 1, s.signed_in)
        return s._replace(starts=s.starts + 1, agents=(*s.agents, agent))

    def _single(self, s: State) -> Iterator[Step]:
        if s.singles and len(s.agents) < PLACES:
            started = self._with_agent(s)._replace(singles=s.singles - 1)
            yield Step("an agent outside the queue starts", started)

    def _agents(self, s: State) -> Iterator[Step]:
        for index, agent in enumerate(s.agents):
            rest = s.agents[:index] + s.agents[index + 1 :]
            if agent.shown:
                yield self._saved(s._replace(agents=rest), agent)
                continue
            if agent.is_known:
                shown = (*rest, agent._replace(shown="works"))
                yield Step("an agent shows that it works", s._replace(agents=_sorted(shown)))
            if not agent.is_known or not s.signed_in:
                shown = (*rest, agent._replace(shown="signed out"))
                yield Step("an agent shows a sign-out", s._replace(agents=_sorted(shown)))
            yield Step("an agent ends and shows nothing", s._replace(agents=rest))

    def _saved(self, s: State, agent: Agent) -> Step:
        works = agent.shown == "works"
        if agent.start >= s.truth.start:
            s = s._replace(truth=s.truth.told(agent.start, works=works))
        if works:
            s = s._replace(agents=_sorted((*s.agents, agent._replace(shown=""))))
        if not self.has(Protection.SAVED_WITH_THE_LINE):
            return Step("only the line is saved", s._replace(unsaved=(agent.start, works)))
        return Step("the line and what it shows are saved", self._told(s, agent.start, works))

    def _told(self, s: State, start: int, works: bool) -> State:
        if start < s.stored.start and self.has(Protection.NEWEST_START_WINS):
            return s
        return s._replace(stored=s.stored.told(start, works=works))

    def _world(self, s: State) -> Iterator[Step]:
        if s.unsaved is not None:
            start, works = s.unsaved
            late = self._told(s._replace(unsaved=None), start, works)
            yield Step("what the line shows is saved late", late)
        if not s.starting and (s.stored.wait or s.truth.wait):
            stored = s.stored.waited() if self.has(Protection.WAIT_ENDS) else s.stored
            yield Step("time passes", s._replace(stored=stored, truth=s.truth.waited()))
        if not s.signed_in:
            yield Step("you sign in", s._replace(signed_in=True))
        elif s.sign_outs:
            out = s._replace(signed_in=False, sign_outs=s.sign_outs - 1)
            yield Step("the provider signs you out", out)
        if s.crashes:
            stored = s.stored if self.has(Protection.STORED) else Known()
            stopped = s._replace(crashes=s.crashes - 1, starting="", unsaved=None, stored=stored)
            yield Step("Nightdokk restarts", stopped)


def _sorted(agents: tuple[Agent, ...]) -> tuple[Agent, ...]:
    return tuple(sorted(agents))


def broken_guarantees(s: State) -> Iterator[str]:
    if s.early:
        yield "a queued run started before the wait was over"
    settled = not (s.starting or s.unsaved)
    if settled and (s.stored.start, s.stored.works) != (s.truth.start, s.truth.works):
        yield "what is stored is not what the newest agent showed"


class Explored(NamedTuple):
    states: int
    broken: dict[str, State]


def explore(model: Model, start: State) -> Explored:
    before: dict[State, list[State]] = {start: []}
    broken: dict[str, State] = {}
    waiting = deque([start])
    while waiting:
        state = waiting.popleft()
        found = list(broken_guarantees(state))
        for guarantee in found:
            broken.setdefault(guarantee, state)
        if found:
            continue
        for step in model.steps(state):
            if step.state not in before:
                before[step.state] = []
                waiting.append(step.state)
            before[step.state].append(state)
    if not broken and set(before) - _can_empty_the_queue(before):
        broken["the queue waits for ever"] = start
    return Explored(len(before), broken)


def _can_empty_the_queue(before: dict[State, list[State]]) -> set[State]:
    waiting = [state for state in before if not state.queue]
    reached = set(waiting)
    while waiting:
        for state in before[waiting.pop()]:
            if state not in reached:
                reached.add(state)
                waiting.append(state)
    return reached
