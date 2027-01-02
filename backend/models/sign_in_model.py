from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

WORKING_STARTS = 2
BY_YOU = ("you sign in", "you press Try again")


class Protection(StrEnum):
    STORED = "what an agent showed is stored, not worked out from its session"
    SAVED_WITH_THE_LINE = "it is saved together with the line of output that shows it"
    NEWEST_START_WINS = "an agent that started earlier never overrules a later one"
    NO_TRY_WITHOUT_A_SIGN_IN = "after a sign-out nothing held starts before a sign-in"
    ONE_TRY = "only one try runs at a time"
    TRY_SAVED_FIRST = "the try is saved before its agent starts"
    TRY_ENDS = "a try that ends without an answer makes room for the next one"
    MARK_STAYS = "the mark of a sign-in stays until it is stored"
    SIGN_IN_HAS_A_PLACE = "a sign-in counts against agents that started before it, not after"
    MARK_READ_FIRST = "a mark is read before the next agent gets its number"
    MARKS_IN_ORDER = "one reader at a time reads a mark and stores it"
    CANCELLED_TRY_ENDS = "the next work may try when a paused try is cancelled"
    EVERY_SIGN_OUT_WAITS = "every session that meets a sign-out waits for a sign-in"
    WAITING_MAY_TRY = "a waiting session can be the try"
    ONE_MOMENT = "all that allows a try is read and the try is saved at one moment"
    PAUSE = "after an overload no held work starts for a while"
    FEWER_STARTS = "after an overload fewer agents start at once"
    ONCE_A_BURST = "agents that started before the last overload do not lower the number again"
    STAYS_KNOWN = "that stays so after every place is back"
    ASKED_AGAIN = "a paused session asks again right before its agent starts"
    NEVER_ZERO = "at least one agent may start"
    MORE_AGAIN = "starts that work raise the number again"
    PACE_STORED = "what an overload changed is stored"
    PACE_FIRST = "a try is given out only when the overload lets it start"
    PROOF_MAKES_ROOM = "an agent that has shown that it works makes room for the next start"


class Agent(NamedTuple):
    start: int
    is_known: bool
    is_held: bool = False
    is_try: bool = False
    shown: str = ""
    is_proven: bool = False


class Pace(NamedTuple):
    fewer: int = 0
    lowered_at: int = 0
    worked: int = 0
    is_pausing: bool = False


class Known(NamedTuple):
    start: int = 0
    works: bool = True
    sign_in: int = 0

    @property
    def may_try(self) -> bool:
        return self.works or self.sign_in > self.start


class State(NamedTuple):
    queue: int = 2
    waiting: int = 1
    signed_in: bool = True
    agents: tuple[Agent, ...] = ()
    starts: int = 0
    stored: Known = Known()
    truth: Known = Known()
    mark: bool = False
    is_told: bool = False
    starting: str = ""
    starts_as_try: bool = False
    is_trying: bool = False
    paused_try: bool = False
    unsaved: tuple[int, bool] | None = None
    unsaved_try: bool = False
    problem: str = ""
    singles: int = 0
    sign_outs: int = 0
    crashes: int = 0
    lost_marks: int = 0
    pauses: int = 0
    sessions: int = 0
    held_mark: str = ""
    resting: int = 0
    has_looked: bool = False
    places: int = 2
    overloads: int = 0
    pace: Pace = Pace()
    true_pace: Pace = Pace()


class Step(NamedTuple):
    label: str
    state: State


def _sorted(agents: tuple[Agent, ...]) -> tuple[Agent, ...]:
    return tuple(sorted(agents))


def _renumbered(s: State) -> State:
    late = () if s.unsaved is None else (s.unsaved[0],)
    known = (s.stored.start, s.stored.sign_in, s.truth.start, s.truth.sign_in)
    paces = (s.pace.lowered_at, s.true_pace.lowered_at)
    used = {0, *known, *late, *paces, *(agent.start for agent in s.agents)}
    place = {number: index for index, number in enumerate(sorted(used))}

    def moved(known: Known) -> Known:
        return known._replace(start=place[known.start], sign_in=place[known.sign_in])

    return s._replace(
        starts=len(place) - 1,
        agents=tuple(agent._replace(start=place[agent.start]) for agent in s.agents),
        stored=moved(s.stored),
        truth=moved(s.truth),
        unsaved=None if s.unsaved is None else (place[s.unsaved[0]], s.unsaved[1]),
        pace=s.pace._replace(lowered_at=place[s.pace.lowered_at]),
        true_pace=s.true_pace._replace(lowered_at=place[s.true_pace.lowered_at]),
    )


def _unproven(s: State) -> int:
    return sum(not agent.is_proven for agent in s.agents)


def _has_room(s: State, pace: Pace, starting: int) -> bool:
    return not pace.fewer or starting < s.places - pace.fewer


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._held_work(s)
        yield from self._single(s)
        yield from self._agents(s)
        yield from self._cancelled_try(s)
        yield from self._time(s)
        yield from self._sign_ins(s)
        yield from self._second_reader(s)
        yield from self._crash(s)

    def _held_work(self, s: State) -> Iterator[Step]:
        if s.starting:
            yield from self._about_to_start(s)
            return
        if s.unsaved_try:
            yield Step("the try is saved late", s._replace(unsaved_try=False, is_trying=True))
            return
        if len(s.agents) >= s.places:
            return
        if not self._overload_allows(s):
            yield from self._held_back(s)
            return
        if s.has_looked:
            looked = s._replace(has_looked=False)
            yield Step("a queued run starts on what was read", self._decided(looked, "queue"))
            return
        if s.paused_try:
            if not s.resting and self._may_start(s._replace(is_trying=False)):
                yield Step("the paused try may go on", self._decided(s, "waiting"))
            return
        if self._may_start(s):
            yield from self._first_work(s)

    def _about_to_start(self, s: State) -> Iterator[Step]:
        asks_again = s.starting == "waiting" and self.has(Protection.ASKED_AGAIN)
        if asks_again and not self._overload_allows(s):
            yield Step("the paused session is refused and waits again", self._refused(s))
            return
        yield Step("the agent of the held work starts", self._started(s))
        yield Step("the start fails, and its work with it", self._failed_start(s))

    def _held_back(self, s: State) -> Iterator[Step]:
        if not s.true_pace.is_pausing and _has_room(s, s.true_pace, _unproven(s)):
            needless = s._replace(problem="work waits although the overload lets it start")
            yield Step("the work has to wait", needless)
        if not self.has(Protection.PACE_FIRST) and not s.stored.works and self._may_start(s):
            yield Step("a try is given out, and then has to wait", s._replace(is_trying=True))

    def _first_work(self, s: State) -> Iterator[Step]:
        if s.waiting:
            if s.stored.works or self.has(Protection.WAITING_MAY_TRY):
                yield Step("a waiting session may start", self._decided(s, "waiting"))
        elif s.queue and self.has(Protection.ONE_MOMENT):
            yield Step("a queued run may start", self._decided(s, "queue"))
        elif s.queue:
            yield Step("the queue reads what allows a start", s._replace(has_looked=True))

    def _overload_allows(self, s: State) -> bool:
        if s.pace.is_pausing:
            return False
        counted = _unproven(s) if self.has(Protection.PROOF_MAKES_ROOM) else len(s.agents)
        return _has_room(s, s.pace, counted)

    def _may_start(self, s: State) -> bool:
        if s.stored.works:
            return True
        if self.has(Protection.NO_TRY_WITHOUT_A_SIGN_IN) and not s.stored.may_try:
            return False
        return not (s.is_trying and self.has(Protection.ONE_TRY))

    def _decided(self, s: State, work: str) -> State:
        others = any(agent.is_try for agent in s.agents)
        problem = ""
        if not s.truth.may_try:
            problem = "held work started without a sign-in"
        elif not s.truth.works and others:
            problem = "two tries ran at once"
        elif not s.truth.works and work == "queue" and s.waiting:
            problem = "a queued run tried before a waiting session"
        elif s.true_pace.is_pausing:
            problem = "held work started right after an overload"
        elif not _has_room(s, s.true_pace, _unproven(s)):
            problem = "too many agents started at once after an overload"
        s = s._replace(starting=work, problem=problem, paused_try=False)
        s = s._replace(starts_as_try=not s.truth.works)
        is_try = not s.stored.works and self.has(Protection.TRY_SAVED_FIRST)
        return s._replace(is_trying=is_try)

    def _without_work(self, s: State) -> State:
        if s.starting == "queue":
            return s._replace(starting="", starts_as_try=False, queue=s.queue - 1)
        return s._replace(starting="", starts_as_try=False, waiting=s.waiting - 1)

    def _failed_start(self, s: State) -> State:
        return self._try_over(self._without_work(s))._replace(sessions=s.sessions - 1)

    def _try_over(self, s: State) -> State:
        return s._replace(is_trying=False) if self.has(Protection.TRY_ENDS) else s

    def _refused(self, s: State) -> State:
        return s._replace(starting="", starts_as_try=False, paused_try=s.is_trying)

    def _started(self, s: State) -> State:
        if s.starting == "waiting" and s.true_pace.is_pausing:
            s = s._replace(problem="an agent started although an overload came before it")
        late = not s.stored.works and not self.has(Protection.TRY_SAVED_FIRST)
        started = self._with_agent(s, is_held=True, is_try=s.starts_as_try)
        return self._without_work(started)._replace(unsaved_try=late)

    def _with_agent(self, s: State, *, is_held: bool, is_try: bool = False) -> State:
        if s.mark and self.has(Protection.MARK_READ_FIRST):
            s = self._read_mark(s)
        agent = Agent(s.starts + 1, s.signed_in, is_held, is_try)
        return s._replace(starts=s.starts + 1, agents=_sorted((*s.agents, agent)))

    def _single(self, s: State) -> Iterator[Step]:
        if s.singles and len(s.agents) + bool(s.starting) < s.places:
            started = self._with_agent(s, is_held=False)
            started = started._replace(singles=s.singles - 1, sessions=s.sessions + 1)
            yield Step("an agent that is not held starts", started)

    def _agents(self, s: State) -> Iterator[Step]:
        for index, agent in enumerate(s.agents):
            rest = s._replace(agents=s.agents[:index] + s.agents[index + 1 :])
            if agent.shown:
                yield self._saved(rest, agent)
                continue
            if agent.is_known:
                yield Step("an agent shows that it works", self._shows(rest, agent, "works"))
            if not agent.is_known or not s.signed_in:
                yield Step("an agent shows a sign-out", self._shows(rest, agent, "signed out"))
            ended = self._try_over(rest) if agent.is_try else rest
            ended = ended._replace(sessions=s.sessions - 1)
            yield Step("an agent ends and shows nothing", ended)
            if s.pauses:
                paused = rest._replace(
                    resting=s.resting + 1,
                    pauses=s.pauses - 1,
                    paused_try=agent.is_try or s.paused_try,
                )
                yield Step("an agent pauses and shows nothing", paused)
            if s.overloads:
                yield Step("an agent meets an overload", self._overloaded(rest, agent))

    def _overloaded(self, rest: State, agent: Agent) -> State:
        s = rest._replace(
            resting=rest.resting + 1,
            overloads=rest.overloads - 1,
            paused_try=agent.is_try or rest.paused_try,
        )
        true_pace = self._lowered(s, s.true_pace, agent, as_designed=True)
        return s._replace(pace=self._lowered(s, s.pace, agent), true_pace=true_pace)

    def _lowered(self, s: State, pace: Pace, agent: Agent, *, as_designed: bool = False) -> Pace:
        def has(protection: Protection) -> bool:
            return as_designed or self.has(protection)

        pace = pace._replace(is_pausing=has(Protection.PAUSE))
        is_known = agent.start <= pace.lowered_at
        if not pace.fewer and not has(Protection.STAYS_KNOWN):
            is_known = False
        if is_known and has(Protection.ONCE_A_BURST):
            return pace
        most = s.places - 1 if has(Protection.NEVER_ZERO) else s.places
        fewer = min(pace.fewer + 1, most) if has(Protection.FEWER_STARTS) else 0
        return pace._replace(fewer=fewer, lowered_at=s.starts, worked=0)

    def _raised(self, pace: Pace, agent: Agent, *, as_designed: bool = False) -> Pace:
        if not pace.fewer or agent.is_proven or agent.start <= pace.lowered_at:
            return pace
        if not as_designed and not self.has(Protection.MORE_AGAIN):
            return pace
        if pace.worked + 1 < WORKING_STARTS:
            return pace._replace(worked=pace.worked + 1)
        return pace._replace(fewer=pace.fewer - 1, worked=0)

    def _cancelled_try(self, s: State) -> Iterator[Step]:
        if s.paused_try:
            gone = s._replace(paused_try=False, sessions=s.sessions - 1)
            if s.resting:
                gone = gone._replace(resting=s.resting - 1)
            else:
                gone = gone._replace(waiting=s.waiting - 1)
            if self.has(Protection.CANCELLED_TRY_ENDS):
                gone = self._try_over(gone)
            yield Step("the paused try is cancelled", gone)

    def _time(self, s: State) -> Iterator[Step]:
        if s.resting:
            due = s._replace(resting=s.resting - 1, waiting=s.waiting + 1)
            yield Step("time passes, and a paused session may continue", due)
        if s.pace.is_pausing or s.true_pace.is_pausing:
            over = s._replace(
                pace=s.pace._replace(is_pausing=False),
                true_pace=s.true_pace._replace(is_pausing=False),
            )
            yield Step("the pause after an overload is over", over)

    def _second_reader(self, s: State) -> Iterator[Step]:
        if self.has(Protection.MARKS_IN_ORDER):
            return
        if s.mark and not s.held_mark:
            yield Step("a second reader has read the mark", s._replace(held_mark="newest"))
        if s.held_mark == "old" or (s.held_mark and s.mark):
            stored = self._read_mark(s)._replace(mark=s.mark and s.held_mark == "old")
            yield Step("the second reader stores its mark", stored._replace(held_mark=""))

    def _shows(self, rest: State, agent: Agent, shown: str) -> State:
        return rest._replace(agents=_sorted((*rest.agents, agent._replace(shown=shown))))

    def _saved(self, s: State, agent: Agent) -> Step:
        works = agent.shown == "works"
        if agent.start >= s.truth.start:
            s = s._replace(truth=s.truth._replace(start=agent.start, works=works))
        if works:
            again = agent._replace(shown="", is_try=False, is_proven=True)
            s = s._replace(
                agents=_sorted((*s.agents, again)),
                pace=self._raised(s.pace, agent),
                true_pace=self._raised(s.true_pace, agent, as_designed=True),
            )
        elif agent.is_held or self.has(Protection.EVERY_SIGN_OUT_WAITS):
            s = s._replace(waiting=s.waiting + 1)
        if agent.is_try:
            s = self._try_over(s)
        if works and s.truth.works:
            others = tuple(other._replace(is_try=False) for other in s.agents)
            s = s._replace(agents=_sorted(others), is_trying=False, paused_try=False)
            s = s._replace(starts_as_try=False)
        if not self.has(Protection.SAVED_WITH_THE_LINE):
            return Step("only the line is saved", s._replace(unsaved=(agent.start, works)))
        return Step("the line and what it shows are saved", self._told(s, agent.start, works))

    def _told(self, s: State, start: int, works: bool) -> State:
        if start < s.stored.start and self.has(Protection.NEWEST_START_WINS):
            return s
        stored = s.stored._replace(start=start, works=works)
        if not works and not self.has(Protection.SIGN_IN_HAS_A_PLACE):
            stored = stored._replace(sign_in=0)
        return s._replace(stored=stored)

    def _sign_ins(self, s: State) -> Iterator[Step]:
        if s.unsaved is not None:
            start, works = s.unsaved
            late = self._told(s._replace(unsaved=None), start, works)
            yield Step("what the line shows is saved late", late)
        if s.mark:
            yield Step("the mark of the sign-in is read", self._read_mark(s))
        if s.signed_in and s.sign_outs:
            out = s._replace(signed_in=False, is_told=False, sign_outs=s.sign_outs - 1)
            yield Step("the provider signs you out", out)
        if not s.signed_in:
            number = s.starts + 1
            truth = s.truth._replace(sign_in=number)
            signed_in = s._replace(signed_in=True, starts=number, truth=truth)
            held = "old" if s.held_mark else ""
            told = signed_in._replace(mark=True, is_told=True, held_mark=held)
            yield Step("you sign in", told)
            if s.lost_marks:
                lost = signed_in._replace(lost_marks=s.lost_marks - 1)
                yield Step("you sign in, and Nightdokk is not told", lost)
        if not s.stored.may_try and not s.mark:
            number = s.starts + 1
            pressed = s._replace(
                starts=number,
                stored=s.stored._replace(sign_in=number),
                truth=s.truth._replace(sign_in=number),
                is_told=s.signed_in,
            )
            yield Step("you press Try again", pressed)

    def _read_mark(self, s: State) -> State:
        number = s.starts + 1
        stored = s.stored._replace(sign_in=number)
        return s._replace(mark=False, starts=number, stored=stored)

    def _crash(self, s: State) -> Iterator[Step]:
        if not s.crashes:
            return
        stopped = s._replace(crashes=s.crashes - 1, starting="", unsaved=None, unsaved_try=False)
        stopped = stopped._replace(starts_as_try=False, held_mark="", has_looked=False)
        if s.starting == "queue":
            stopped = self._try_over(stopped)
        elif s.starting == "waiting":
            stopped = stopped._replace(paused_try=s.is_trying)
        if not self.has(Protection.STORED):
            stopped = stopped._replace(stored=Known(), is_trying=False, paused_try=False)
        if not self.has(Protection.PACE_STORED):
            stopped = stopped._replace(pace=Pace())
        yield Step("Nightdokk restarts", stopped)
        if s.mark and not self.has(Protection.MARK_STAYS):
            yield Step("Nightdokk restarts after it took the mark", stopped._replace(mark=False))


def _sessions(s: State) -> int:
    return s.queue + s.waiting + s.resting + len(s.agents)


def broken_guarantees(s: State) -> Iterator[str]:
    if s.problem:
        yield s.problem
    if len(s.agents) + bool(s.starting) > s.places:
        yield "more agents run than there are places"
    if _sessions(s) != s.sessions:
        yield "a session is lost"
    settled = not (s.starting or s.unsaved)
    if settled and (s.stored.start, s.stored.works) != (s.truth.start, s.truth.works):
        yield "what is stored is not what the newest agent showed"
    if s.pace.fewer > s.true_pace.fewer:
        yield "fewer agents may start than the overload asks for"
    if s.pace.fewer >= s.places:
        yield "no agent may start any more"


class Explored(NamedTuple):
    states: int
    broken: dict[str, State]


class _Edge(NamedTuple):
    source: State
    by_you: bool


def explore(model: Model, start: State) -> Explored:
    start = start._replace(sessions=_sessions(start))
    before: dict[State, list[_Edge]] = {start: []}
    broken: dict[str, State] = {}
    waiting = deque([start])
    while waiting:
        state = waiting.popleft()
        found = list(broken_guarantees(state))
        for guarantee in found:
            broken.setdefault(guarantee, state)
        if found:
            continue
        for label, reached in model.steps(state):
            after = _renumbered(reached)
            if after not in before:
                before[after] = []
                waiting.append(after)
            before[after].append(_Edge(state, label.startswith(BY_YOU)))
    if not broken:
        broken.update(_stuck(before))
    return Explored(len(before), broken)


def _stuck(before: dict[State, list[_Edge]]) -> Iterator[tuple[str, State]]:
    with_you = _can_finish(before, with_you=True)
    alone = _can_finish(before, with_you=False)
    for state in before:
        if state not in with_you:
            yield "the work waits for ever", state
            return
    for state in before:
        if state.signed_in and state.is_told and state not in alone:
            yield "after a sign-in the work waits for you", state
            return


def _can_finish(before: dict[State, list[_Edge]], *, with_you: bool) -> set[State]:
    waiting = [state for state in before if not (state.queue or state.waiting or state.resting)]
    reached = set(waiting)
    while waiting:
        for edge in before[waiting.pop()]:
            if edge.source not in reached and (with_you or not edge.by_you):
                reached.add(edge.source)
                waiting.append(edge.source)
    return reached
