from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

WORKING = frozenset({"provisioning", "running"})
REST = frozenset({"question", "limit", "paused", "failed", "cancelled"})
LIVE = frozenset({"running", "created", "starting"})
RAN = frozenset({"running", "stopped"})
CHANGING = frozenset({"stop", "create", "start", "remove"})
EXECUTORS = ("executor", "other")
DECIDERS = ("reader", "stop", "pause", "timer", "message")
GIVES_UP = "give up"
ANY_REST = "any rest"
ONCE = frozenset({"stop", "pause"})

AT_ONCE = "two actions never change the containers at once"
TWO_AGENTS = "two agents never work at once"
CANCELLED_STAYS = "after a cancel nothing runs or starts until a new message"
CANCEL_KEPT = "an accepted cancel always ends the session as cancelled"
HANDED_ONCE = "a message is given to an agent at most once"
CHANGED = "nobody acts on a session that changed meanwhile"
BY_ITSELF = "an agent goes on by itself only after a pause for a limit"
KEEPS = "a live session keeps its container"
GIVEN_UP = "an action is never given up because Podman does not answer"
DELIVERED = "an action is never given up after its message reached an agent"
REPLACED = "no container is created or started for an action that was replaced"
NEVER_RAN = "a session never ends or waits by a container that never ran"
WAITS = "nothing waits for ever"
ONLY_WORKING = "a container runs only in a session that is working"
OWNED = "without a waiting action only the container that the session needs runs"
OVER_IS_OVER = "an archived session has no waiting action"
ARCHIVE_KEEPS = "an archive cancels a working session and keeps every other state"
ARCHIVE_WAITS = "an accepted archive waits until the session is archived"
CANCEL_WAITS = "an accepted cancel waits until the session is cancelled"
LEFT = "in the end no unneeded container is left"
REALLY_WORKS = "in the end a session that is working has a running container"


class Rule(StrEnum):
    ONE_EXECUTOR = "one executor at a time carries out the actions of a session"
    SAVED_ACTION = "an action is saved in the database"
    KEPT_ACTION = "an action stays until it is carried out"
    CANCEL_STAYS = "nothing but a cancel or an archive replaces an action that waits"
    ARCHIVE_STAYS = "a cancel does not replace an archive"
    SAME_ACTION = "the executor saves a state only if the action is still the same"
    CHECK_BEFORE_CALL = "the executor creates or starts only if the action is still the same"
    RESUME_A_LIMIT = "the system resumes only a session that waits for a limit"
    CHECK_STATE = "an action is saved only for the state it was decided on"
    CHECK_CONTAINER = "an action is saved only for the container it was decided on"
    STOP_FIRST = "the containers are stopped before the end is saved"
    FIND_BY_LABEL = "containers are found by their label"
    FIND_BY_ACTION = "a container carries the number of the action that started it"
    TIME_LIMITS = "every Podman call has a time limit"
    CREATE_THEN_START = "a container is created before it is started"
    REMOVE_CREATED = "a container that never started is removed"
    START_ONCE = "a container is started at most once"
    KEEP_TRYING = "only an error that Podman answers with can end the tries"
    GIVE_UP_UNSTARTED = "only a refused create or start can end the tries"
    CLEANUP = "without an action the executor stops what nobody needs"


ALL_RULES = frozenset(Rule)


class Container(NamedTuple):
    status: str
    launch: int
    ran: bool = False


class Work(NamedTuple):
    at: str = "idle"
    todo: tuple[int, ...] = ()
    action: str = ""
    launch: int = 0
    container: int = 0
    silent: bool = False


class Decision(NamedTuple):
    at: str = "idle"
    action: str = ""
    container: int = 0
    seen: str = "running"
    by_itself: bool = False


NOTHING, OVER = Decision(), Decision("over")
IDLE, ABSENT = Work(), Work("absent")


class State(NamedTuple):
    session: str = "provisioning"
    saved: int = 0
    action: str = "run"
    launch: int = 1
    containers: tuple[Container, ...] = ()
    executor: Work = IDLE
    other: Work = ABSENT
    reader: Decision = NOTHING
    stop: Decision = NOTHING
    pause: Decision = NOTHING
    timer: Decision = NOTHING
    message: Decision = NOTHING
    accepted: bool = False
    closing: bool = False
    archived: bool = False
    faults: int = 0
    restarts: int = 0
    broken: frozenset[str] = frozenset()

    def numbers(self) -> range:
        return range(1, len(self.containers) + 1)

    def status(self, number: int) -> str:
        return self.containers[number - 1].status

    def is_now(self, number: int, status: str) -> "State":
        ran = status == "running" or self.containers[number - 1].ran
        changed = self.containers[number - 1]._replace(status=status, ran=ran)
        before, after = self.containers[: number - 1], self.containers[number:]
        return self._replace(containers=(*before, changed, *after))

    def waits_for(self, work: Work) -> bool:
        return self.action == work.action and self.launch == work.launch

    def runs(self, number: int) -> "State":
        launch = self.containers[number - 1].launch
        started = self.is_now(number, "running")
        return started.breaks(HANDED_ONCE) if self.was_handed(launch) else started

    def was_handed(self, launch: int) -> bool:
        return any(container.ran and container.launch == launch for container in self.containers)

    def needs(self, number: int) -> bool:
        return self.session == "running" and number == self.saved

    def works(self, name: str, work: Work) -> "State":
        return self._replace(**{name: work})

    def decides(self, name: str, decision: Decision) -> "State":
        return self._replace(**{name: decision})

    def breaks(self, guarantee: str) -> "State":
        return self._replace(broken=self.broken | {guarantee})


class Step(NamedTuple):
    label: str
    state: State
    optional: bool = False


class Call(NamedTuple):
    label: str
    worked: State
    late: str = ""


@dataclass(frozen=True)
class Model:
    rules: frozenset[Rule] = ALL_RULES
    most_launches: int = 2
    messages_race: bool = False

    def has(self, rule: Rule) -> bool:
        return rule in self.rules

    def failed(self, s: State, name: str, *, silent: bool = True) -> State:
        work: Work = getattr(s, name)
        fewer = s._replace(faults=s.faults - 1)
        if work.action and not self.has(Rule.KEPT_ACTION):
            fewer = fewer._replace(action="")
        unstarted = work.at in {"create", "start"} or not self.has(Rule.GIVE_UP_UNSTARTED)
        heard = not silent or not self.has(Rule.KEEP_TRYING)
        may_give_up = work.action == "run" and unstarted and heard
        gives_up = Work("failed", action=work.action, launch=work.launch, silent=silent)
        return fewer.works(name, gives_up if may_give_up else IDLE)

    def calls(self, s: State, name: str, call: Call) -> Iterator[Step]:
        label, worked, late = call
        yield Step(f"{name} {label}", worked)
        if not s.faults:
            return
        yield Step(f"{name} {label}: refused", self.failed(s, name, silent=False))
        failed = self.failed(s, name)
        yield Step(f"{name} {label}: no answer", failed)
        unknown = failed._replace(containers=worked.containers, broken=worked.broken)
        yield Step(f"{name} {label}: done, but reported as failed", unknown)
        if not self.has(Rule.TIME_LIMITS):
            hung = s._replace(faults=s.faults - 1).works(name, Work("hung"))
            yield Step(f"{name} {label}: never answers", hung)
        elif late:
            number = getattr(s, name).container or len(worked.containers)
            ran = number in s.numbers() and s.containers[number - 1].ran
            pending = Container(late, worked.containers[number - 1].launch, ran)
            slow = (*worked.containers[: number - 1], pending, *worked.containers[number:])
            yield Step(f"{name} {label}: too slow, ends later", failed._replace(containers=slow))

    def live(self, s: State) -> tuple[int, ...]:
        statuses = LIVE if self.has(Rule.REMOVE_CREATED) else {"running"}
        numbers = s.numbers() if self.has(Rule.FIND_BY_LABEL) else (s.saved,)
        return tuple(n for n in numbers if n and s.status(n) in statuses)

    def begins(self, s: State, name: str) -> Work | None:
        live = self.live(s)
        if s.action == "run":
            return self._begins_run(s, live)
        if s.action:
            wanted = Work("save", action=s.action, launch=s.launch)
            stops_now = live and self.has(Rule.STOP_FIRST)
            return wanted._replace(at="stop", todo=live) if stops_now else wanted
        if not self.has(Rule.CLEANUP):
            return None
        if unneeded := tuple(n for n in live if not s.needs(n)):
            return Work("stop", unneeded)
        ended = tuple(n for n in s.numbers() if s.status(n) == "stopped" and not s.needs(n))
        return Work("remove", ended) if ended else None

    def _begins_run(self, s: State, live: tuple[int, ...]) -> Work:
        run = Work("create", action="run", launch=s.launch)
        mine: list[int] = []
        once = self.has(Rule.START_ONCE)
        if self.has(Rule.FIND_BY_ACTION):
            same = [n for n in s.numbers() if s.containers[n - 1].launch == s.launch]
            known = [n for n in same if s.status(n) in (RAN if once else LIVE | RAN)]
            mine = sorted(known, key=lambda n: s.status(n) not in RAN)[:1]
        if mine and s.status(mine[0]) in RAN:
            return run._replace(at="save", container=mine[0])
        if old := tuple(n for n in live if n not in mine):
            return run._replace(at="stop", todo=old)
        return run._replace(at="start", container=mine[0]) if mine else run

    def carries_out(self, s: State, name: str) -> Iterator[Step]:
        work: Work = getattr(s, name)
        match work.at:
            case "idle":
                if begun := self.begins(s, name):
                    yield Step(
                        f"{name} begins: {begun.at} for {begun.action}", s.works(name, begun)
                    )
            case "stop" | "remove":
                yield from self._tidies(s, name)
            case "create" | "start":
                yield from self._starts(s, name)
            case "save":
                yield from self._saves(s, name)
            case "failed":
                yield from self._after_failure(s, name)
            case _:
                return

    def _tidies(self, s: State, name: str) -> Iterator[Step]:
        work: Work = getattr(s, name)
        number, *rest = work.todo
        mine = work.action in {"run", GIVES_UP} and s.containers[number - 1].launch == work.launch
        if mine and self.has(Rule.FIND_BY_ACTION) and s.status(number) in RAN:
            yield Step(f"{name} finds that {number} has run", s.works(name, IDLE))
            return
        gone = work.at == "remove" or s.status(number) in {"created", "starting"}
        after = s.is_now(number, "gone" if gone else "stopped")
        then = work._replace(at="save", todo=()) if work.action == GIVES_UP else IDLE
        after = after.works(name, work._replace(todo=tuple(rest)) if rest else then)
        verb = "removes" if gone else "stops"
        yield from self.calls(s, name, Call(f"{verb} {number}", after))

    def _starts(self, s: State, name: str) -> Iterator[Step]:
        work: Work = getattr(s, name)
        split = self.has(Rule.CREATE_THEN_START)
        if not s.waits_for(work):
            if self.has(Rule.CHECK_BEFORE_CALL):
                yield Step(f"{name} finds another action", s.works(name, IDLE))
                return
            s = s.breaks(REPLACED)
        if work.at == "create" and split:
            created = s._replace(containers=(*s.containers, Container("created", work.launch)))
            number = len(created.containers)
            then = created.works(name, work._replace(at="start", container=number))
            yield from self.calls(s, name, Call(f"creates {number}", then, "creating"))
            return
        number = work.container
        started = s
        if work.at == "create":
            started = s._replace(containers=(*s.containers, Container("created", work.launch)))
            number = len(started.containers)
        started = started.runs(number)
        then = started.works(name, work._replace(at="save", container=number))
        late = "starting" if split else "coming"
        yield from self.calls(s, name, Call(f"starts {number}", then, late))

    def _saves(self, s: State, name: str) -> Iterator[Step]:
        work: Work = getattr(s, name)
        over = s.works(name, IDLE)
        waiting = "run" if work.action == GIVES_UP else work.action
        same = s.action == waiting and s.launch == work.launch
        if not same and self.has(Rule.SAME_ACTION):
            yield Step(f"{name} finds another action", over)
            return
        done = over._replace(action="")
        if work.action == "run":
            done = done._replace(session="running", saved=work.container)
        elif work.action == GIVES_UP:
            done = self._given_up(done, work)
        elif work.action == "archived":
            last = "cancelled" if s.session in WORKING else s.session
            done = done._replace(session=last, archived=True)
        else:
            done = done._replace(session=work.action)
        if s.archived:
            done = done.breaks(CHANGED)
        yield Step(f"{name} saves {done.session}", done)
        if s.faults:
            yield Step(f"{name} cannot save", self.failed(s, name))

    def _given_up(self, done: State, work: Work) -> State:
        failed = done._replace(session="failed")
        if work.silent:
            failed = failed.breaks(GIVEN_UP)
        return failed.breaks(DELIVERED) if done.was_handed(work.launch) else failed

    def _after_failure(self, s: State, name: str) -> Iterator[Step]:
        work: Work = getattr(s, name)
        yield Step(f"{name} will try again", s.works(name, IDLE))
        todo = self.live(s) if self.has(Rule.STOP_FIRST) else ()
        gives_up = work._replace(at="stop" if todo else "save", todo=todo, action=GIVES_UP)
        yield Step("the tries run out", s.works(name, gives_up))

    def closes(self, s: State) -> Iterator[Step]:
        if s.closing:
            may_cancel = not self.has(Rule.ARCHIVE_STAYS) and s.action == "archived"
        else:
            archived = s._replace(action="archived", accepted=False, closing=True)
            yield Step("an archive is accepted", archived, optional=True)
            may_cancel = s.session != "cancelled"
        if may_cancel and not s.accepted:
            sent = s._replace(action="cancelled", accepted=True)
            yield Step("a cancel is accepted", sent, optional=True)

    def reads(self, s: State) -> Iterator[Step]:
        if not s.saved or s.reader != NOTHING or s.session != "running" or s.action:
            return
        status = s.status(s.saved)
        if status == "running":
            for action in ("question", "limit", "failed"):
                seen = s.decides("reader", Decision("write", action, s.saved))
                yield Step(f"the reader reports from a live agent: {action}", seen, optional=True)
            return
        for action in ("failed", "question", "limit"):
            seen = s.decides("reader", Decision("write", action, s.saved))
            if status in {"created", "creating", "starting"}:
                seen = seen.breaks(NEVER_RAN)
            yield Step(f"the reader sees the end: {action}", seen)

    def decides(self, s: State) -> Iterator[Step]:
        yield from self.reads(s)
        for name, action in (("stop", "failed"), ("pause", "paused")):
            if getattr(s, name) == NOTHING and s.session == "running":
                decided = s.decides(name, Decision("write", action, s.saved))
                yield Step(f"a {name} is decided", decided, optional=True)
        if s.session in REST and not s.archived and s.launch < self.most_launches:
            yield from self._messages(s)
        for name in DECIDERS:
            if getattr(s, name).at == "write":
                yield from self._writes_action(s, name)

    def _messages(self, s: State) -> Iterator[Step]:
        alone = s.timer == NOTHING and s.message == NOTHING
        if not alone and not self.messages_race:
            return
        if s.timer == NOTHING:
            yield from self._resumes(s)
        if s.message != NOTHING:
            return
        if s.session == "question":
            answer = Decision("write", "run", s.saved, s.session)
            yield Step("a question is answered", s.decides("message", answer), optional=True)
        written = s.decides("message", Decision("write", "run", seen=ANY_REST))
        yield Step("an ordinary message is written", written, optional=True)

    def _resumes(self, s: State) -> Iterator[Step]:
        if s.session == "limit" or not self.has(Rule.RESUME_A_LIMIT):
            resume = Decision("write", "run", s.saved, s.session, by_itself=True)
            yield Step("a resume is decided", s.decides("timer", resume), optional=True)

    def _writes_action(self, s: State, name: str) -> Iterator[Step]:
        decision: Decision = getattr(s, name)
        over = s.decides(name, OVER if name in ONCE else NOTHING)
        ordinary = decision.seen == ANY_REST
        fits = s.session in REST if ordinary else s.session == decision.seen
        right_state = fits and not s.archived
        right_container = ordinary or s.saved == decision.container
        busy = s.action and self.has(Rule.CANCEL_STAYS)
        outdated = not right_state and self.has(Rule.CHECK_STATE)
        other = not right_container and self.has(Rule.CHECK_CONTAINER)
        if busy or outdated or other:
            yield Step(f"the {name} finds the session changed", over)
        elif decision.action == "run" and s.launch == self.most_launches:
            yield Step(f"the search ends before the {name} starts one more agent", over)
        else:
            written = self._written(over, decision)
            if not right_state or not right_container:
                written = written.breaks(CHANGED)
            yield from self._saves_action(s, name, written, over)

    def _written(self, over: State, decision: Decision) -> State:
        if decision.action != "run":
            return over._replace(action=decision.action)
        run = over._replace(action="run", launch=over.launch + 1, session="running", accepted=False)
        by_itself = decision.by_itself and over.session != "limit"
        return run.breaks(BY_ITSELF) if by_itself else run

    def _saves_action(self, s: State, name: str, written: State, over: State) -> Iterator[Step]:
        yield Step(f"the {name} saves the action {written.action}", written)
        if s.faults:
            yield Step(f"the {name} cannot save its action", over._replace(faults=s.faults - 1))

    def outside(self, s: State) -> Iterator[Step]:
        later = {"creating": "created", "starting": "running", "coming": "running"}
        for number in s.numbers():
            status = s.status(number)
            if status in later:
                arrived = s.is_now(number, "created") if status == "creating" else s.runs(number)
                yield Step(f"{number} is {later[status]} late", arrived)
            if status == "running":
                yield Step(f"{number} exits", s.is_now(number, "stopped"), optional=True)
        if s.restarts:
            for lost in self._left_by_a_restart(s):
                yield Step("Nightdokk restarts", self.restarts(lost), optional=True)

    def _left_by_a_restart(self, s: State) -> Iterator[State]:
        yield s
        work = s.executor
        if work.at in {"create", "start"} and not s.waits_for(work):
            if self.has(Rule.CHECK_BEFORE_CALL):
                return
            s = s.breaks(REPLACED)
        if work.at == "create":
            late = "creating" if self.has(Rule.CREATE_THEN_START) else "coming"
            yield s._replace(containers=(*s.containers, Container(late, work.launch)))
        elif work.at == "start":
            yield s.is_now(work.container, "starting")

    def restarts(self, s: State) -> State:
        calm: dict[str, Decision] = {}
        for name in DECIDERS:
            once = name in ONCE and getattr(s, name) != NOTHING
            calm[name] = OVER if once else NOTHING
        action = s.action if self.has(Rule.SAVED_ACTION) else ""
        other = ABSENT if s.other == ABSENT else IDLE
        fresh = s._replace(executor=IDLE, other=other, action=action, restarts=s.restarts - 1)
        return fresh._replace(**calm)

    def steps(self, s: State) -> Iterator[Step]:
        yield from self.carries_out(s, "executor")
        if not self.has(Rule.ONE_EXECUTOR):
            yield from self.carries_out(s, "other")
        yield from self.closes(s)
        yield from self.decides(s)
        yield from self.outside(s)


def broken_guarantees(s: State, *, settled: bool) -> Iterator[str]:
    yield from s.broken
    yield from _broken_by_the_session(s)
    yield from _broken_by_the_executor(s)
    if settled:
        yield from _broken_at_the_end(s)


def checked(step: Step, before: State) -> Step:
    after = step.state
    if before.archived or not after.archived:
        return step
    kept = "cancelled" if before.session in WORKING else before.session
    return step if after.session == kept else step._replace(state=after.breaks(ARCHIVE_KEEPS))


def _broken_by_the_session(s: State) -> Iterator[str]:
    running = [n for n in s.numbers() if s.status(n) == "running"]
    if len(running) > 1:
        yield TWO_AGENTS
    if s.accepted and s.session == "cancelled" and running:
        yield CANCELLED_STAYS
    if s.accepted and not_cancelled(s) and s.action != "cancelled":
        yield CANCEL_WAITS
    if s.closing and not s.archived and s.action != "archived":
        yield ARCHIVE_WAITS
    if s.archived and s.action:
        yield OVER_IS_OVER
    if running and s.session not in WORKING:
        yield ONLY_WORKING
    if not s.action and any(not s.needs(n) for n in running):
        yield OWNED


def _broken_by_the_executor(s: State) -> Iterator[str]:
    working = [work for work in (s.executor, s.other) if work.at in CHANGING]
    if len(working) > 1:
        yield AT_ONCE
    if not s.action and any(s.needs(n) for work in working if not work.action for n in work.todo):
        yield KEEPS


def _broken_at_the_end(s: State) -> Iterator[str]:
    if s.accepted and not_cancelled(s):
        yield CANCEL_KEPT
    if s.action or s.session == "provisioning" or s.executor.at == "hung":
        yield WAITS
    if any(s.status(n) != "gone" and not s.needs(n) for n in s.numbers()):
        yield LEFT
    if s.session in WORKING and _no_agent_runs(s):
        yield REALLY_WORKS


def _no_agent_runs(s: State) -> bool:
    return all(s.status(n) != "running" for n in s.numbers())


def not_cancelled(s: State) -> bool:
    return s.session != "cancelled"


class Explored(NamedTuple):
    states: int
    broken: dict[str, list[str]]
    raced: bool


def explore(model: Model, start: State, *, until: str = "") -> Explored:
    if not model.has(Rule.ONE_EXECUTOR):
        start = start._replace(other=IDLE)
    came_from: dict[State, tuple[State, str] | None] = {start: None}
    queue = deque([start])
    broken: dict[str, list[str]] = {}
    while queue:
        state = queue.popleft()
        steps = [checked(step, state) for step in model.steps(state)]
        settled = all(step.optional for step in steps)
        for guarantee in broken_guarantees(state, settled=settled):
            broken.setdefault(guarantee, _path(came_from, state))
        if until in broken:
            break
        if state.broken:
            continue
        for step in steps:
            if step.state not in came_from:
                came_from[step.state] = (state, step.label)
                queue.append(step.state)
    raced = any(state.timer.at == state.message.at == "write" for state in came_from)
    return Explored(len(came_from), broken, raced)


def _path(came_from: dict[State, tuple[State, str] | None], state: State) -> list[str]:
    labels: list[str] = []
    while (previous := came_from[state]) is not None:
        state, label = previous
        labels.append(label)
    return labels[::-1]
