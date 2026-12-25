from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import Literal, NamedTuple

FINAL = frozenset({"completed", "failed", "cancelled"})

type Work = Literal["agent", "proxy", "report"]
type Todo = tuple[tuple[int, Work], ...]


class Protection(StrEnum):
    FIND_BY_LABEL = "containers are found by their label"
    CLEANUP = "a background cleanup"
    CLEANUP_SEES_PROXIES = "the cleanup looks at proxies"
    REPORT_ONCE = "a container is reported once"
    CLEANUP_TAKES_TURNS = "a launch and the cleanup take turns"
    CANCEL_WAITS = "a cancel waits for a launch"
    READER_YIELDS = "the log reader yields to a cancel"
    FAILED_START_WAITS = "a failed start waits for the cancel"


class Container(NamedTuple):
    agent: bool = True
    proxy: bool = True
    reports: int = 0


class Place(NamedTuple):
    at: str = "idle"
    todo: Todo = ()
    then: str = ""
    container: int = 0


IDLE, DONE = Place(), Place("done")


class State(NamedTuple):
    session: str = "provisioning"
    saved: int = 0
    containers: tuple[Container, ...] = ()
    turn: str = "launch"
    cancels: int = 0
    launch: Place = Place("start")
    reader: Place = IDLE
    first: Place = IDLE
    second: Place = IDLE
    stop: Place = IDLE
    cleanup: Place = IDLE
    fetch: Place = IDLE
    fetches: int = 0
    outages: int = 0
    stop_failures: int = 0
    proxy_failures: int = 0
    save_failures: int = 0
    restarts: int = 0
    answers: frozenset[str] = frozenset()

    def numbers(self) -> range:
        return range(1, len(self.containers) + 1)

    def container(self, number: int) -> Container:
        return self.containers[number - 1]

    def with_container(self, number: int, changed: Container) -> "State":
        before, after = self.containers[: number - 1], self.containers[number:]
        return self._replace(containers=(*before, changed, *after))

    def needs(self, number: int) -> bool:
        return self.session == "running" and number == self.saved


class Step(NamedTuple):
    label: str
    state: State
    optional: bool = False


@dataclass(frozen=True)
class Model:
    without: Protection | None = None
    most_containers: int = 2

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def all_of_session(self, s: State) -> Todo:
        numbers = s.numbers() if self.has(Protection.FIND_BY_LABEL) else (s.saved,)
        return tuple((number, "agent") for number in numbers if number)

    def work(self, s: State, actor: str, done: State, failed: State) -> Iterator[Step]:
        place: Place = getattr(s, actor)
        (number, kind), rest = place.todo[0], place.todo[1:]
        container = s.container(number)

        def go(start: State, todo: Todo) -> State:
            if todo:
                return start._replace(**{actor: place._replace(todo=todo)})
            return done._replace(containers=start.containers, proxy_failures=start.proxy_failures)

        if kind == "agent":
            stopped = s.with_container(number, container._replace(agent=False))
            yield Step(f"{actor} stops {number}", go(stopped, ((number, "proxy"), *rest)))
            if container.agent and s.stop_failures:
                left = failed._replace(stop_failures=s.stop_failures - 1)
                yield Step(f"{actor} cannot stop {number}", left)
        elif kind == "proxy":
            closed = s.with_container(number, container._replace(proxy=False))
            yield Step(f"{actor} closes proxy {number}", go(closed, ((number, "report"), *rest)))
            if container.proxy and s.proxy_failures:
                left = s._replace(proxy_failures=s.proxy_failures - 1)
                yield Step(f"{actor} cannot close proxy {number}", go(left, rest))
        else:
            again = not self.has(Protection.REPORT_ONCE)
            count = container.reports + 1 if again else 1
            reported = s.with_container(number, container._replace(reports=min(count, 2)))
            yield Step(f"{actor} reports {number}", go(reported, rest))

    def launches(self, s: State) -> Iterator[Step]:
        place, free = s.launch, s._replace(launch=IDLE, turn="")
        after_failure = Place("fail") if s.session == "provisioning" else IDLE
        match place.at:
            case "idle":
                yield from self._resumes(s)
            case "stop old":
                yield from self.work(s, "launch", s._replace(launch=Place("start")), free)
            case "start":
                number = len(s.containers) + 1
                started = (*s.containers, Container())
                save = Place("save", container=number)
                yield Step(f"{number} starts", s._replace(containers=started, launch=save))
                yield Step("no start", free._replace(launch=after_failure))
            case "save":
                saved = free._replace(session="running", saved=place.container)
                yield Step(
                    f"launch saves {place.container}", saved if s.session not in FINAL else free
                )
                if s.save_failures:
                    undo = Place("undo", ((place.container, "agent"),))
                    left = s._replace(launch=undo, save_failures=s.save_failures - 1)
                    yield Step("launch cannot save", left)
            case "undo":
                ended = free._replace(launch=after_failure)
                yield from self.work(s, "launch", ended, ended)
            case _:
                yield from self._fails_to_start(s)

    def _resumes(self, s: State) -> Iterator[Step]:
        if s.session not in {"waiting", "paused"} or s.turn or s.cancels:
            return
        if s.session == "paused":
            yield Step("retries run out", s._replace(session="failed"), optional=True)
        if len(s.containers) < self.most_containers:
            todo = self.all_of_session(s)
            place = Place("stop old", todo) if todo else Place("start")
            yield Step("a resume begins", s._replace(launch=place, turn="launch"), optional=True)

    def _fails_to_start(self, s: State) -> Iterator[Step]:
        free = s._replace(launch=IDLE)
        if s.session != "provisioning":
            yield Step("the session has ended already", free)
        elif not s.cancels and s.turn != "ending":
            yield Step("the start fails", free._replace(session="failed"))
        elif not self.has(Protection.FAILED_START_WAITS):
            yield Step("the failed start leaves the session to the cancel", free)

    def reads(self, s: State) -> Iterator[Step]:
        place, number = s.reader, s.reader.container
        yields = self.has(Protection.READER_YIELDS) and s.cancels
        reading = s.needs(number) and s.turn != "ending" and not yields
        match place.at:
            case "idle":
                if s.session == "running":
                    follow = s._replace(reader=Place("follow", container=s.saved))
                    yield Step("the reader follows", follow, optional=True)
            case "follow":
                yield from self._ends_turn(s, number, reading=reading)
            case "clean":
                write = s._replace(reader=place._replace(at="write", todo=()))
                yield from self.work(s, "reader", write, s._replace(reader=IDLE))
            case _:
                ended = s._replace(reader=IDLE)
                if reading:
                    ended = ended._replace(session=place.then)
                yield Step(f"the reader writes {place.then}", ended)

    def _ends_turn(self, s: State, number: int, *, reading: bool) -> Iterator[Step]:
        container = s.container(number)
        if container.agent:
            exited = s.with_container(number, container._replace(agent=False))
            yield Step(f"{number} exits", exited, optional=True)
        if not s.needs(number):
            yield Step("the reader stops reading", s._replace(reader=IDLE))
        elif reading:
            for state in ("waiting", "paused", "completed"):
                kind: Work = "proxy" if state == "completed" else "agent"
                clean = Place("clean", ((number, kind),), state, number)
                yield Step(f"the turn ends: {state}", s._replace(reader=clean), optional=True)

    def ends(self, s: State, actor: str) -> Iterator[Step]:
        place: Place = getattr(s, actor)
        cancels = actor != "stop"
        match place.at:
            case "idle":
                if cancels and s.session not in FINAL:
                    sent = s._replace(**{actor: Place("claim")}, cancels=s.cancels + 1)
                    yield Step(f"{actor} is sent", sent, optional=True)
                elif not cancels and s.session == "running":
                    yield Step("a stop begins", s._replace(stop=Place("claim")), optional=True)
            case "claim":
                yield from self._claims(s, actor)
            case "clean":
                write = s._replace(**{actor: Place("write")})
                refused = _answered(s, actor, "refused")._replace(turn="")
                yield from self.work(s, actor, write, refused)
            case "write":
                state = "cancelled" if s.cancels else "failed"
                ended = _answered(s, actor, "cancelled")._replace(turn="", session=state)
                yield Step(f"{actor} writes {state}", ended)
            case _:
                return

    def _claims(self, s: State, actor: str) -> Iterator[Step]:
        waits = self.has(Protection.CANCEL_WAITS)
        if s.turn == "ending":
            return
        if s.turn and waits:
            yield Step(f"{actor} waited too long", _answered(s, actor, "refused"))
        elif s.session in FINAL or (actor == "stop" and s.session != "running"):
            answer = "cancelled" if s.session == "cancelled" else "lost"
            yield Step(f"{actor} comes too late", _answered(s, actor, answer))
        else:
            todo = self.all_of_session(s)
            place = Place("clean", todo) if todo else Place("write")
            yield Step(f"{actor} claims", s._replace(**{actor: place}, turn="ending"))

    def unneeded(self, s: State) -> Todo:
        proxies = self.has(Protection.CLEANUP_SEES_PROXIES)
        return tuple(
            (number, "agent")
            for number in s.numbers()
            if not s.needs(number)
            and (s.container(number).agent or (proxies and s.container(number)[1:] != (False, 1)))
        )

    def cleans(self, s: State) -> Iterator[Step]:
        takes_turns = self.has(Protection.CLEANUP_TAKES_TURNS)
        turn = "" if s.turn == "cleanup" else s.turn
        rest = s._replace(cleanup=IDLE, turn=turn)
        if s.cleanup.todo:
            yield from self.work(s, "cleanup", rest, rest)
        elif s.cleanup.at == "look":
            todo = self.unneeded(s)
            looked = s._replace(cleanup=Place("clean", todo)) if todo else rest
            yield Step("the cleanup reads the session and Podman", looked)
        elif self.has(Protection.CLEANUP) and self.unneeded(s):
            if not takes_turns:
                yield Step("the cleanup begins", s._replace(cleanup=Place("look")))
            elif not s.turn and not s.cancels:
                claimed = s._replace(cleanup=Place("look"), turn="cleanup")
                yield Step("the cleanup begins", claimed)

    def fetches(self, s: State) -> Iterator[Step]:
        if s.fetch.todo:
            fetched = s._replace(fetch=DONE)
            gave_up = DONE if s.fetches else IDLE
            yield from self.work(s, "fetch", fetched, s._replace(fetch=gave_up, fetches=1))
        elif s.fetch == IDLE and s.session in FINAL:
            todo = self.all_of_session(s)
            yield Step("the fetch begins", s._replace(fetch=Place("clean", todo) if todo else DONE))

    def breaks(self, s: State) -> Iterator[Step]:
        if s.outages and s.session == "running" and not s.turn:
            left = s._replace(outages=s.outages - 1)
            yield Step("an outage pauses", left._replace(session="paused"), optional=True)
            if not s.cancels:
                yield Step("an outage fails", left._replace(session="failed"), optional=True)
        if s.restarts:
            yield Step("Nightdokk restarts", _restarted(s), optional=True)

    def steps(self, s: State) -> Iterator[Step]:
        yield from self.launches(s)
        yield from self.reads(s)
        for actor in ("first", "second", "stop"):
            yield from self.ends(s, actor)
        yield from self.cleans(s)
        yield from self.fetches(s)
        yield from self.breaks(s)


def _answered(s: State, actor: str, answer: str) -> State:
    if actor == "stop":
        return s._replace(stop=DONE)
    return s._replace(
        **{actor: DONE}, cancels=s.cancels - 1, answers=s.answers | frozenset({answer})
    )


def _restarted(s: State) -> State:
    session, saved = s.session, s.saved
    if session == "provisioning":
        found = bool(s.containers) and s.containers[-1].agent
        session, saved = ("running", len(s.containers)) if found else ("failed", saved)
    gone = {
        actor: DONE if getattr(s, actor) != IDLE else IDLE for actor in ("first", "second", "stop")
    }
    calm = {"launch": IDLE, "reader": IDLE, "cleanup": IDLE}
    fetch = IDLE if s.fetch.todo else s.fetch
    lost = s._replace(session=session, saved=saved, turn="", cancels=0, fetch=fetch)
    return lost._replace(**gone, **calm, restarts=s.restarts - 1)


def broken_guarantees(s: State, *, settled: bool) -> Iterator[str]:
    agents = {number for number in s.numbers() if s.container(number).agent}
    unneeded = [number for number in s.numbers() if not s.needs(number)]
    if "cancelled" in s.answers and (s.session != "cancelled" or agents):
        yield "after a successful cancel no container runs"
    if "lost" in s.answers:
        yield "a cancel never loses"
    if any(s.needs(number) for number, _ in s.cleanup.todo):
        yield "the cleanup never stops a container that is needed"
    if any(container.reports > 1 for container in s.containers):
        yield "refused hosts are reported once"
    if not settled:
        return
    if any(s.container(number) != (False, False, 1) for number in unneeded):
        yield "in the end no unneeded container or proxy runs, and each is reported"
    if s.turn or s.cancels or s.session == "provisioning":
        yield "nothing waits for ever"


class Explored(NamedTuple):
    states: int
    broken: dict[str, list[str]]


def explore(model: Model, start: State) -> Explored:
    came_from: dict[State, tuple[State, str] | None] = {start: None}
    queue = deque([start])
    broken: dict[str, list[str]] = {}
    while queue:
        state = queue.popleft()
        steps = list(model.steps(state))
        settled = all(step.optional for step in steps)
        for guarantee in broken_guarantees(state, settled=settled):
            broken.setdefault(guarantee, _path(came_from, state))
        if broken and model.without is not None:
            break
        for step in steps:
            if step.state not in came_from:
                came_from[step.state] = (state, step.label)
                queue.append(step.state)
    return Explored(len(came_from), broken)


def _path(came_from: dict[State, tuple[State, str] | None], state: State) -> list[str]:
    labels: list[str] = []
    while (previous := came_from[state]) is not None:
        state, label = previous
        labels.append(label)
    return labels[::-1]
