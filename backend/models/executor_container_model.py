from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import Literal, NamedTuple

FINAL = frozenset({"cancelled", "failed"})
ABSENT = frozenset({"gone", "killed"})

type Operation = Literal["create", "start", "stop", "discard", "remove"]
type Answer = Literal["done", "failed", "lost"]


class Protection(StrEnum):
    ATTEMPT_ID = "a container is found again by the id of its attempt"
    LOST_IS_NOT_FAILED = "a lost answer is not a failed start"
    STARTED_ONCE = "a start without an answer is not sent again"
    SEEN_AT_WORK_KEPT = "an agent that started without an answer is kept"
    REMOVAL_IS_FINAL = "a container is never followed once its removal is sent"
    CLEARED_FIRST = "a container is removed before another one takes its place"
    OLD_STOPPED_FIRST = "a launch first stops what an earlier one left"
    LOOKS_BEFORE_START = "the server looks for a cancel after the create"
    SENT_WITH_THE_LOOK = "nothing comes between that look and the sending of the start"
    CANCEL_WAITS = "a cancel waits for a launch"
    LOST_STOP_REPEATED = "a stop without an answer is repeated"
    UNSTARTED_REMOVED = "a container that never started is removed, not stopped"
    CLEANUP = "a background cleanup"
    CLEANUP_TAKES_TURNS = "a launch and the cleanup take turns"
    UNSTARTED_NOT_FOLLOWED = "a restart does not follow a container that never started"


class Container(NamedTuple):
    attempt: int
    launch: int
    agent: str = "created"
    runs: int = 0
    seen_started: bool = False


class Call(NamedTuple):
    operation: Operation
    target: int


class Place(NamedTuple):
    at: str = "idle"
    container: int = 0
    todo: tuple[Call, ...] = ()


IDLE = Place()


class State(NamedTuple):
    session: str = "provisioning"
    goal: str = ""
    saved: int = 0
    containers: tuple[Container, ...] = ()
    attempt: int = 1
    launched: int = 1
    turn: str = "launch"
    launch: Place = Place("create")
    close: Place = IDLE
    cleanup: Place = IDLE
    recovery: Place = IDLE
    late: tuple[Call, ...] = ()
    launches: int = 0
    stops: int = 0
    lost: int = 0
    failures: int = 0
    save_failures: int = 0
    restarts: int = 0
    reason_to_fail: bool = False
    started_after_cancel: bool = False
    crashed: bool = False
    fetched: bool = False

    def container(self, number: int) -> Container:
        return self.containers[number - 1]

    def present(self) -> tuple[tuple[int, Container], ...]:
        numbered = enumerate(self.containers, start=1)
        return tuple((number, found) for number, found in numbered if found.agent not in ABSENT)

    def needs(self, number: int) -> bool:
        return self.session == "running" and number == self.saved

    def unneeded(self) -> tuple[int, ...]:
        return tuple(number for number, _ in self.present() if not self.needs(number))


class Step(NamedTuple):
    label: str
    state: State
    optional: bool = False


class Outcome(NamedTuple):
    label: str
    state: State
    answer: Answer


def _with_container(s: State, number: int, changed: Container) -> State:
    before, after = s.containers[: number - 1], s.containers[number:]
    return s._replace(containers=(*before, changed, *after))


def performed(s: State, call: Call) -> State:
    if call.operation == "create":
        return s._replace(containers=(*s.containers, Container(call.target, s.launched)))
    container = s.container(call.target)
    match call.operation, container.agent:
        case "start", "created" | "ended" | "stopped":
            changed = container._replace(agent="running", runs=container.runs + 1)
        case "stop", "running":
            changed = container._replace(agent="stopped")
        case "discard", "running":
            changed = container._replace(agent="killed")
        case "discard" | "remove", "created" | "ended" | "stopped":
            changed = container._replace(agent="gone")
        case _:
            return s
    return _with_container(s, call.target, changed)


def _is_refused(s: State, call: Call) -> bool:
    if call.operation == "create":
        return False
    agent = s.container(call.target).agent
    return (call.operation == "start" and agent in ABSENT) or (
        call.operation == "remove" and agent == "running"
    )


def outcomes(s: State, call: Call) -> Iterator[Outcome]:
    name = f"{call.operation} {call.target}"
    answer: Answer = "failed" if _is_refused(s, call) else "done"
    yield Outcome(f"{name}: {answer}", performed(s, call), answer)
    for label, left, seen in _troubles(s):
        yield Outcome(f"{name}: {label}, nothing happened", left, seen)
        yield Outcome(f"{name}: {label}, but it happened", performed(left, call), seen)
        late = left._replace(late=tuple(sorted((*left.late, call))))
        yield Outcome(f"{name}: {label}, and it happens later", late, seen)


def _troubles(s: State) -> Iterator[Outcome]:
    if s.lost:
        yield Outcome("no answer", s._replace(lost=s.lost - 1), "lost")
    if s.failures:
        fewer = s._replace(failures=s.failures - 1, reason_to_fail=True)
        yield Outcome("Podman reports a failure", fewer, "failed")


def listings(s: State) -> Iterator[Outcome]:
    yield Outcome("the containers are listed", s, "done")
    for label, left, seen in _troubles(s):
        yield Outcome(f"the containers are not listed: {label}", left, seen)


def _without_first(place: Place) -> Place:
    return place._replace(todo=place.todo[1:])


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._lands(s)
        yield from self._exits(s)
        yield from self._user(s)
        yield from self._restarts(s)
        if s.recovery != IDLE:
            yield from self._recovers(s)
            return
        yield from self._launches(s)
        yield from self._closes(s)
        yield from self._cleans(s)

    def _lands(self, s: State) -> Iterator[Step]:
        for place, call in enumerate(s.late):
            fewer = s._replace(late=(*s.late[:place], *s.late[place + 1 :]))
            name = f"{call.operation} {call.target}"
            yield Step(f"the late {name} happens", performed(fewer, call))
            yield Step(f"the late {name} never happens", fewer)

    def _exits(self, s: State) -> Iterator[Step]:
        for number, container in s.present():
            if container.agent == "running":
                ended = _with_container(s, number, container._replace(agent="ended"))
                label = f"the agent in {number} ends by itself"
                yield Step(label, ended, optional=True)

    def _user(self, s: State) -> Iterator[Step]:
        waits = s.close if s.close != IDLE else Place("wait")
        if s.session not in FINAL and s.goal != "cancelled":
            cancelled = s._replace(goal="cancelled", close=waits)
            yield Step("a cancel is saved", cancelled, optional=True)
        if s.session == "running" and not s.goal and s.stops:
            ending = s._replace(goal="paused", close=waits, stops=s.stops - 1)
            yield Step("the end of the turn is saved", ending, optional=True)
        if s.session == "running" and not s.goal and s.container(s.saved).agent == "ended":
            paused = s._replace(goal="paused", close=waits)
            yield Step("the log reader sees that the agent ended", paused)
        if s.session == "running" and not s.goal and _was_stopped(s):
            stopped = s._replace(goal="failed", close=waits)
            yield Step("the log reader sees that the container was stopped", stopped)

    def _restarts(self, s: State) -> Iterator[Step]:
        if not s.restarts:
            return
        calm = s._replace(
            turn="",
            launch=IDLE,
            close=Place("wait") if s.goal else IDLE,
            cleanup=IDLE,
            recovery=Place("list"),
            restarts=s.restarts - 1,
            reason_to_fail=True,
            crashed=True,
        )
        yield Step("the server restarts", calm, optional=True)
        for call in self._sent(s):
            late = calm._replace(late=tuple(sorted((*s.late, call))))
            label = f"the server restarts, and the old executor still has {call.operation}"
            yield Step(label, late, optional=True)

    def _sent(self, s: State) -> Iterator[Call]:
        for place in (s.launch, s.close, s.cleanup):
            yield from place.todo[:1]
        call = self._call_of_launch(s)
        if call is not None:
            yield call

    def _call_of_launch(self, s: State) -> Call | None:
        number = s.launch.container
        match s.launch.at:
            case "create":
                return Call("create", s.attempt)
            case "start":
                return Call("start", number)
            case "clear" | "give back":
                return Call("discard", number)
            case "stop again":
                return Call("stop", number)
            case _:
                return None

    def _recovers(self, s: State) -> Iterator[Step]:
        if s.recovery.at == "list":
            for label, left, answer in listings(s):
                found = self._found_after_restart(s)
                decide = left._replace(recovery=Place("decide", found))
                yield Step(f"recovery: {label}", decide if answer == "done" else left)
            return
        number, opened = s.recovery.container, s._replace(recovery=IDLE)
        if s.session != "provisioning" or s.goal:
            yield Step("the recovery leaves the session as it is", opened)
        elif number:
            followed = opened._replace(session="running", saved=number)
            yield Step(f"the recovery follows {number}", followed)
        else:
            yield Step("the recovery fails the start", opened._replace(session="failed"))

    def _found_after_restart(self, s: State) -> int:
        only_started = self.has(Protection.UNSTARTED_NOT_FOLLOWED)
        found = (n for n, container in s.present() if container.runs or not only_started)
        return next(found, 0)

    def _launches(self, s: State) -> Iterator[Step]:
        match s.launch.at:
            case "idle":
                yield from self._begins(s)
            case "list old":
                yield from self._lists_old(s)
            case "stop old":
                yield from self._stops_old(s)
            case "find" | "look at it":
                yield from self._looks(s)
            case "check" | "send":
                yield from self._sends_start(s)
            case "save":
                yield from self._saves(s)
            case _:
                yield from self._calls(s)

    def _begins(self, s: State) -> Iterator[Step]:
        if s.session == "paused" and not (s.turn or s.goal) and s.launches:
            stops = self.has(Protection.OLD_STOPPED_FIRST)
            begun = s._replace(
                launch=Place("list old" if stops else "create"),
                turn="launch",
                launches=s.launches - 1,
                attempt=s.attempt + 1,
                launched=s.launched + 1,
            )
            yield Step("a launch begins", begun, optional=True)

    def _lists_old(self, s: State) -> Iterator[Step]:
        for label, left, answer in listings(s):
            todo = self._to_stop(s)
            stop = left._replace(launch=Place("stop old" if todo else "create", todo=todo))
            yield Step(f"launch: {label}", stop if answer == "done" else _launch_over(left))

    def _stops_old(self, s: State) -> Iterator[Step]:
        rest = _without_first(s.launch)
        following = rest if rest.todo else Place("create")
        for label, left, answer in outcomes(s, s.launch.todo[0]):
            goes_on = left._replace(launch=following)
            yield Step(f"launch: {label}", goes_on if answer == "done" else _launch_over(left))

    def _calls(self, s: State) -> Iterator[Step]:
        call = self._call_of_launch(s)
        if call is None:
            return
        for label, after, answer in outcomes(s, call):
            yield Step(f"launch: {label}", self._after(s.launch, after, answer))

    def _after(self, place: Place, after: State, answer: Answer) -> State:
        gives_up = answer == "lost" and not self.has(Protection.LOST_IS_NOT_FAILED)
        if gives_up or place.at in {"give back", "stop again"}:
            return _launch_over(after)
        match place.at:
            case "create":
                return self._after_create(after, answer)
            case "start":
                again = "look at it" if self.has(Protection.STARTED_ONCE) else "start"
                following = {"done": "save", "lost": again, "failed": "give back"}[answer]
                return after._replace(launch=place._replace(at=following))
            case _:
                return self._after_clear(place, after, answer)

    def _after_create(self, after: State, answer: Answer) -> State:
        if answer == "done":
            return after._replace(launch=Place("check", len(after.containers)))
        return after._replace(launch=Place("find")) if answer == "lost" else _launch_over(after)

    def _after_clear(self, place: Place, after: State, answer: Answer) -> State:
        if answer == "done" or not self.has(Protection.CLEARED_FIRST):
            return after._replace(launch=Place("create"), attempt=after.attempt + 1)
        if not self.has(Protection.REMOVAL_IS_FINAL):
            return after._replace(launch=place._replace(at="look at it"))
        return after if answer == "lost" else _launch_over(after)

    def _looks(self, s: State) -> Iterator[Step]:
        for label, left, answer in listings(s):
            match answer:
                case "done" if s.launch.at == "find":
                    yield Step(f"launch: {label}", self._found(s))
                case "done":
                    yield Step(f"launch: {label}", self._seen(s, s.launch.container))
                case "lost":
                    yield Step(f"launch: {label}", left)
                case _:
                    yield Step(f"launch: {label}", _launch_over(left))

    def _found(self, s: State) -> State:
        by_attempt = self.has(Protection.ATTEMPT_ID)
        mine = (n for n, c in s.present() if c.attempt == s.attempt or not by_attempt)
        number = next(mine, 0)
        if not number:
            return s._replace(launch=Place("create"))
        following = "save" if s.container(number).runs else "check"
        return s._replace(launch=Place(following, number))

    def _seen(self, s: State, number: int) -> State:
        container = s.container(number)
        if container.agent in ABSENT:
            return s._replace(launch=Place("create"), attempt=s.attempt + 1)
        if not container.runs:
            return s._replace(launch=Place("clear", number))
        following = "save" if self.has(Protection.SEEN_AT_WORK_KEPT) else "clear"
        seen = _with_container(s, number, container._replace(seen_started=True))
        return seen._replace(launch=Place(following, number))

    def _sends_start(self, s: State) -> Iterator[Step]:
        place = s.launch
        sent = s._replace(
            launch=place._replace(at="start"),
            started_after_cancel=s.started_after_cancel or s.goal == "cancelled",
        )
        given_back = s._replace(launch=place._replace(at="give back"))
        if place.at == "send":
            yield Step("the start is sent", sent)
        elif s.goal and self.has(Protection.LOOKS_BEFORE_START):
            yield Step("the launch sees the cancel", given_back)
        elif not self.has(Protection.SENT_WITH_THE_LOOK):
            yield Step("the launch sees no cancel", s._replace(launch=place._replace(at="send")))
        else:
            yield Step("the launch sees no cancel and sends the start", sent)
        if place.at == "check" and s.save_failures:
            fewer = s.save_failures - 1
            failed = given_back._replace(save_failures=fewer, reason_to_fail=True)
            yield Step("the start cannot be noted", failed)
        if place.at == "check" and s.session == "paused":
            yield Step("the connection does not hold, so nothing starts", given_back)

    def _saves(self, s: State) -> Iterator[Step]:
        number, over = s.launch.container, s._replace(launch=IDLE, turn="")
        runs = over._replace(session="running", saved=number)
        yield Step("the launch is saved", over if s.goal else runs)
        if s.save_failures:
            left = s._replace(save_failures=s.save_failures - 1, reason_to_fail=True)
            stop = left._replace(launch=Place("stop again", number))
            yield Step("the launch is not saved", stop)

    def _to_stop(self, s: State) -> tuple[Call, ...]:
        removed = self.has(Protection.UNSTARTED_REMOVED)
        return tuple(
            Call("discard" if container.agent == "created" and removed else "stop", number)
            for number, container in s.present()
            if container.agent in {"created", "running"}
        )

    def _closes(self, s: State) -> Iterator[Step]:
        match s.close.at:
            case "idle" if s.session in FINAL and not (s.fetched or s.turn):
                fetches = s._replace(close=Place("list"), turn="close")
                yield Step("the branch fetch begins", fetches)
            case "wait" if not s.turn or not self.has(Protection.CANCEL_WAITS):
                yield Step("the close begins", s._replace(close=Place("list"), turn="close"))
            case "list":
                for label, left, answer in listings(s):
                    todo = self._to_stop(s)
                    stop = left._replace(close=Place("stop" if todo else "write", todo=todo))
                    yield Step(f"close: {label}", stop if answer == "done" else _close_waits(left))
            case "stop":
                yield from self._stops_to_close(s)
            case "write":
                yield from self._ends_close(s)
            case _:
                return

    def _ends_close(self, s: State) -> Iterator[Step]:
        over = s._replace(close=IDLE, turn="")
        if not s.goal:
            yield Step("the branch is fetched", over._replace(fetched=True))
            return
        yield Step(f"the session is {s.goal}", over._replace(session=s.goal, goal=""))
        if s.save_failures:
            fewer = s._replace(save_failures=s.save_failures - 1)
            yield Step("the close is not saved", _close_waits(fewer))

    def _stops_to_close(self, s: State) -> Iterator[Step]:
        rest = _without_first(s.close)
        following = rest if rest.todo else Place("write")
        for label, left, answer in outcomes(s, s.close.todo[0]):
            trusted = answer == "lost" and not self.has(Protection.LOST_STOP_REPEATED)
            goes_on = answer == "done" or trusted
            after = left._replace(close=following) if goes_on else _close_waits(left)
            yield Step(f"close: {label}", after)

    def _cleans(self, s: State) -> Iterator[Step]:
        match s.cleanup.at:
            case "idle" if self.has(Protection.CLEANUP) and s.unneeded():
                yield from self._begins_cleanup(s)
            case "list":
                for label, left, answer in listings(s):
                    clean = left._replace(cleanup=Place("clean", todo=self._to_clean(s)))
                    goes_on = answer == "done" and clean.cleanup.todo
                    yield Step(f"cleanup: {label}", clean if goes_on else _cleanup_over(left))
            case "clean":
                rest = _without_first(s.cleanup)
                for label, left, _ in outcomes(s, s.cleanup.todo[0]):
                    after = left._replace(cleanup=rest) if rest.todo else _cleanup_over(left)
                    yield Step(f"cleanup: {label}", after)
            case _:
                return

    def _begins_cleanup(self, s: State) -> Iterator[Step]:
        begun = s._replace(cleanup=Place("list"))
        if not self.has(Protection.CLEANUP_TAKES_TURNS):
            yield Step("the cleanup begins", begun)
        elif not s.turn and not s.goal:
            yield Step("the cleanup begins", begun._replace(turn="cleanup"))

    def _to_clean(self, s: State) -> tuple[Call, ...]:
        stops = {call.target: call for call in self._to_stop(s)}
        return tuple(stops.get(number, Call("remove", number)) for number in s.unneeded())


def _was_stopped(s: State) -> bool:
    return s.container(s.saved).agent in {"stopped", *ABSENT}


def _close_waits(s: State) -> State:
    return s._replace(close=Place("wait") if s.goal else IDLE, turn="")


def _cleanup_over(s: State) -> State:
    return s._replace(cleanup=IDLE, turn="" if s.turn == "cleanup" else s.turn)


def _launch_over(s: State) -> State:
    over = s._replace(launch=IDLE, turn="")
    fails = s.session == "provisioning" and not s.goal
    return over._replace(session="failed") if fails else over


def broken_guarantees(s: State, *, settled: bool) -> Iterator[str]:
    running = [number for number, container in s.present() if container.agent == "running"]
    if len(running) > 1:
        yield "two agents never work in one session at once"
    if any(container.runs > 1 for container in s.containers):
        yield "no agent is started twice"
    if s.session == "running":
        yield from _broken_while_running(s)
    if s.fetched and running:
        yield "no agent runs once its branch is fetched"
    if s.session == "cancelled" and running:
        yield "after a cancel no agent runs"
    if s.started_after_cancel:
        yield "no start is sent after a cancel is saved"
    if s.session == "failed" and not s.reason_to_fail:
        yield "a lost answer fails no session"
    if settled:
        yield from _broken_in_the_end(s)


def _broken_while_running(s: State) -> Iterator[str]:
    if not _follows_its_own(s):
        yield "a session follows only the agent of its own attempt"
    if _replaced_its_own(s):
        yield "a launch does not replace an agent that it saw started"
    if not s.goal and _was_stopped(s) and not s.crashed:
        yield "only a crash lets a session follow an agent that we stopped"


def _follows_its_own(s: State) -> bool:
    container = s.container(s.saved)
    return container.attempt == s.attempt and container.runs > 0


def _replaced_its_own(s: State) -> bool:
    followed = s.container(s.saved)
    others = (c for number, c in enumerate(s.containers, start=1) if number != s.saved)
    return any(other.launch == followed.launch and other.seen_started for other in others)


def _broken_in_the_end(s: State) -> Iterator[str]:
    if s.unneeded():
        yield "in the end every unneeded container is removed"
    waits = s.session == "provisioning" or (s.session in FINAL and not s.fetched)
    if s.goal or s.turn or waits or s.recovery != IDLE:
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
