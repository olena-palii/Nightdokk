from collections import deque
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from enum import StrEnum
from functools import partial
from typing import Literal, NamedTuple

FINAL = frozenset({"completed", "failed", "cancelled"})

type Work = Literal["agent", "proxy", "report", "remove"]
type Todo = tuple[tuple[int, Work], ...]


class Protection(StrEnum):
    FIND_BY_LABEL = "containers are found by their label"
    CLEANUP = "a background cleanup"
    CLEANUP_SEES_PROXIES = "the cleanup looks at proxies"
    REPORT_ONCE = "a container is reported once"
    CLEANUP_TAKES_TURNS = "a launch and the cleanup take turns"
    END_YIELDS = "an end looks for a cancel again before it changes the state"
    END_NAMES_CONTAINER = "an end is saved only for the container it was decided on"
    CANCEL_WAITS = "a cancel waits for a launch"
    READER_YIELDS = "the log reader yields to a cancel"
    REMOVAL_TAKES_TURNS = "a launch and the hourly removal take turns"
    REMOVAL_KEEPS_UNREPORTED = "a container without its report is not removed"
    ONE_READER = "a container gets one log reader"
    READER_KEEPS_CONTAINER = "a log reader reads one container only"
    READERS_NOTED_FIRST = "started readers are noted before the sessions are listed"
    UNREAD_IS_NOT_SILENT = "a session without a log reader does not count as silent"
    MISSING_READERS_START = "a running container without a log reader gets one"
    CANCEL_SAVED = "a cancel is saved before it is answered"
    LAUNCH_YIELDS = "a launch leaves the state to a cancel that waits"
    RECOVERY_YIELDS = "the recovery leaves a session to its cancel"
    FAILED_START_SAVED_AGAIN = "a failed start that was not saved is saved again"
    SAVING_AGAIN_YIELDS = "saving a failed start again yields to a cancel"
    RUN_WAITS_FOR_THE_SAVE = "a workflow run does not fail before its step is saved as failed"
    ONLY_ENDED_STARTS_FAIL = "only a start that is over is saved again as failed"
    RECOVERY_FIRST = "nothing acts before the recovery after a restart is over"
    RECOVERY_REPEATED = "a recovery that was cut off is repeated"
    READERS_AFTER_RECOVERY = "log readers start after the recovery"
    TIME_LIMITS = "a Podman call that hangs is given up"
    CREATED_FIRST = "a container is created before it is started"
    UNSTARTED_REMOVED = "a container that never started is removed, not stopped"
    PROXY_FIRST = "a proxy is removed before the container that leads to it"
    UNSTARTED_NOT_FOLLOWED = "a restart does not follow a container that never started"


class Container(NamedTuple):
    agent: bool = True
    proxy: bool = True
    reports: int = 0
    removed: bool = False
    started: bool = True
    late: bool = False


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
    ending: str = ""
    end: Place = IDLE
    ended_another: bool = False
    launch: Place = Place("create")
    attach: Place = IDLE
    check: Place = IDLE
    checks: int = 0
    started: frozenset[int] = frozenset()
    noted: frozenset[int] = frozenset()
    two_readers: bool = False
    reader: Place = IDLE
    first: Place = IDLE
    second: Place = IDLE
    stop: Place = IDLE
    cleanup: Place = IDLE
    removal: Place = IDLE
    recovery: Place = IDLE
    changed_early: bool = False
    changed_waiting: bool = False
    fetch: Place = IDLE
    fetches: int = 0
    outages: int = 0
    stop_failures: int = 0
    proxy_failures: int = 0
    save_failures: int = 0
    report_failures: int = 0
    thread_failures: int = 0
    slow_starts: int = 0
    stopped_unread: bool = False
    unsaved_start: bool = False
    failed_under_way: bool = False
    run_failed: bool = False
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


def _todo(s: State, actor: str) -> Todo:
    place: Place = getattr(s, actor)
    return place.todo


def _go_on(start: State, actor: str, done: State, todo: Todo) -> State:
    if todo:
        return start._replace(**{actor: getattr(start, actor)._replace(todo=todo)})
    return done._replace(
        containers=start.containers,
        proxy_failures=start.proxy_failures,
        report_failures=start.report_failures,
    )


@dataclass(frozen=True)
class Model:
    without: Protection | None = None
    most_containers: int = 2

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def all_of_session(self, s: State) -> Todo:
        numbers = s.numbers() if self.has(Protection.FIND_BY_LABEL) else (s.saved,)
        return tuple(
            (number, "agent") for number in numbers if number and not s.container(number).removed
        )

    def without_container(self, container: Container) -> Container:
        if container.late and not self.has(Protection.CREATED_FIRST):
            return container
        return container._replace(agent=False, proxy=False, removed=True, late=False)

    def half_removed(self, container: Container) -> Container:
        if self.has(Protection.PROXY_FIRST):
            return container._replace(proxy=False)
        return container._replace(agent=False, removed=True, late=False)

    def cannot_remove(self, s: State, number: int, who: str, left: State) -> Iterator[Step]:
        if s.stop_failures:
            left = left._replace(stop_failures=s.stop_failures - 1)
            yield Step(f"{who} cannot remove {number}", left)
            half = self.half_removed(s.container(number))
            yield Step(f"{who} removes half of {number}", left.with_container(number, half))

    def work(self, s: State, actor: str, done: State, failed: State) -> Iterator[Step]:
        (number, kind), *rest = _todo(s, actor)
        container = s.container(number)
        match kind:
            case "agent" if not container.started and self.has(Protection.UNSTARTED_REMOVED):
                gone = s.with_container(number, self.without_container(container))
                yield Step(f"{actor} removes {number}", _go_on(gone, actor, done, tuple(rest)))
                yield from self.cannot_remove(s, number, actor, failed)
            case "agent":
                stopped = s.with_container(number, container._replace(agent=False))
                todo: Todo = ((number, "proxy"), *rest)
                yield Step(f"{actor} stops {number}", _go_on(stopped, actor, done, todo))
                if container.agent and s.stop_failures:
                    left = failed._replace(stop_failures=s.stop_failures - 1)
                    yield Step(f"{actor} cannot stop {number}", left)
            case "proxy":
                yield from self._closes_proxy(s, actor, done)
            case "report":
                yield from self._reports(s, actor, done)
            case "remove" if container.agent:
                yield Step(f"{number} runs, so it stays", _go_on(s, actor, done, tuple(rest)))
            case "remove":
                gone = s.with_container(number, self.without_container(container))
                yield Step(f"{number} is removed", _go_on(gone, actor, done, tuple(rest)))

    def _closes_proxy(self, s: State, actor: str, done: State) -> Iterator[Step]:
        (number, _), *rest = _todo(s, actor)
        container = s.container(number)
        closed = s.with_container(number, container._replace(proxy=False))
        todo: Todo = ((number, "report"), *rest)
        yield Step(f"{actor} closes proxy {number}", _go_on(closed, actor, done, todo))
        if container.proxy and s.proxy_failures:
            left = s._replace(proxy_failures=s.proxy_failures - 1)
            kept = _go_on(left, actor, done, self._without_report(number, rest))
            yield Step(f"{actor} cannot close proxy {number}", kept)

    def _reports(self, s: State, actor: str, done: State) -> Iterator[Step]:
        (number, _), *rest = _todo(s, actor)
        container = s.container(number)
        count = 1 if self.has(Protection.REPORT_ONCE) else min(container.reports + 1, 2)
        reported = s.with_container(number, container._replace(reports=count))
        yield Step(f"{actor} reports {number}", _go_on(reported, actor, done, tuple(rest)))
        if s.report_failures:
            left = s._replace(report_failures=s.report_failures - 1)
            kept = _go_on(left, actor, done, self._without_report(number, rest))
            yield Step(f"{actor} cannot save the report of {number}", kept)

    def _without_report(self, number: int, rest: Iterable[tuple[int, Work]]) -> Todo:
        keeps = self.has(Protection.REMOVAL_KEEPS_UNREPORTED)
        return tuple(work for work in rest if not (keeps and work == (number, "remove")))

    def launches(self, s: State) -> Iterator[Step]:
        place, free = s.launch, s._replace(launch=IDLE, turn="")
        after_failure = Place("fail") if s.session == "provisioning" else IDLE
        match place.at:
            case "idle":
                yield from self._resumes(s)
            case "stop old":
                yield from self.work(s, "launch", s._replace(launch=Place("create")), free)
            case "create":
                yield from self._creates(s, free._replace(launch=after_failure))
            case "begin":
                yield from self._begins(s)
            case "tidy":
                yield from self._tidies(s, free._replace(launch=after_failure))
            case "save":
                saved = _runs(free._replace(saved=place.container))
                leaves = s.session in FINAL or (s.cancels and self.has(Protection.LAUNCH_YIELDS))
                yield Step(f"launch saves {place.container}", free if leaves else saved)
                if s.save_failures:
                    undo = Place("undo", ((place.container, "agent"),))
                    left = s._replace(launch=undo, save_failures=s.save_failures - 1)
                    yield Step("launch cannot save", left)
            case "undo":
                ended = free._replace(launch=after_failure)
                yield from self.work(s, "launch", ended, ended)
            case "fail":
                yield from self._fails_to_start(s)
            case _:
                return

    def _tidies(self, s: State, over: State) -> Iterator[Step]:
        number = s.launch.container
        container = s.container(number)._replace(started=False)
        gone = over.with_container(number, self.without_container(container))
        yield Step(f"the failed launch removes {number}", gone)
        yield from self.cannot_remove(s, number, "the failed launch", over)

    def _creates(self, s: State, over: State) -> Iterator[Step]:
        number = len(s.containers) + 1
        created = (*s.containers, Container(agent=False, started=False))
        begin = Place("begin", container=number)
        yield Step(f"{number} is created", s._replace(containers=created, launch=begin))
        yield Step("no container", over)
        unknown = s._replace(containers=created, launch=begin._replace(at="tidy"))
        yield Step(f"{number} is created, but Podman reports a failure", unknown)

    def _begins(self, s: State) -> Iterator[Step]:
        number = s.launch.container
        container = s.container(number)
        runs = s.with_container(number, container._replace(agent=True, started=True))
        tidy = s.launch._replace(at="tidy")
        yield Step(f"{number} starts", runs._replace(launch=s.launch._replace(at="save")))
        yield Step(f"{number} does not start", s._replace(launch=tidy))
        yield Step(f"{number} starts, but Podman reports a failure", runs._replace(launch=tidy))
        if s.slow_starts:
            slow = s.with_container(number, container._replace(late=True))
            place = tidy if self.has(Protection.TIME_LIMITS) else Place("hung")
            fewer = slow._replace(launch=place, slow_starts=s.slow_starts - 1)
            yield Step(f"the start of {number} hangs", fewer)

    def starts_late(self, s: State) -> Iterator[Step]:
        for number in s.numbers():
            container = s.container(number)
            if container.late:
                runs = container._replace(agent=True, started=True, late=False)
                yield Step(f"{number} starts late", s.with_container(number, runs))

    def _resumes(self, s: State) -> Iterator[Step]:
        if s.session not in {"waiting", "paused"} or s.turn or s.cancels:
            return
        if s.session == "paused":
            yield Step("retries run out", s._replace(session="failed"), optional=True)
        if len(s.containers) < self.most_containers:
            todo = self.all_of_session(s)
            place = Place("stop old", todo) if todo else Place("create")
            yield Step("a resume begins", s._replace(launch=place, turn="launch"), optional=True)

    def _fails_to_start(self, s: State) -> Iterator[Step]:
        free = s._replace(launch=IDLE)
        if s.session != "provisioning":
            yield Step("the session has ended already", free)
        elif not s.cancels and s.turn != "ending":
            yield Step("the start fails", free._replace(session="failed", run_failed=True))
            if s.save_failures:
                left = free._replace(save_failures=s.save_failures - 1, unsaved_start=True)
                too_early = not self.has(Protection.RUN_WAITS_FOR_THE_SAVE)
                yield Step("the failed start is not saved", left._replace(run_failed=too_early))
        else:
            yield Step("the failed start leaves the session to the cancel", free)

    def saves_failed_start(self, s: State) -> Iterator[Step]:
        only_ended = self.has(Protection.ONLY_ENDED_STARTS_FAIL)
        known = s.unsaved_start or (not only_ended and s.session == "provisioning")
        if not known or not self.has(Protection.FAILED_START_SAVED_AGAIN):
            return
        yields = self.has(Protection.SAVING_AGAIN_YIELDS)
        if s.session != "provisioning":
            yield Step("the unsaved start is forgotten", s._replace(unsaved_start=False))
        elif not yields or (not s.cancels and s.turn != "ending"):
            under_way = s.launch != IDLE
            saved = s._replace(session="failed", unsaved_start=False, failed_under_way=under_way)
            yield Step("the failed start is saved again", saved)
            if s.save_failures:
                fewer = s._replace(save_failures=s.save_failures - 1)
                yield Step("the failed start is still not saved", fewer)

    def attaches(self, s: State) -> Iterator[Step]:
        if s.attach != IDLE:
            yield from self._starts_reader(s, s._replace(attach=IDLE), s.attach.container)
        unread = s.session == "running" and s.reader == IDLE
        if unread and not self.has(Protection.UNREAD_IS_NOT_SILENT):
            stopped = s._replace(session="failed", stopped_unread=True)
            yield Step("the stall check stops an unread session", stopped, optional=True)

    def _starts_reader(self, s: State, done: State, number: int) -> Iterator[Step]:
        if number in s.started and self.has(Protection.ONE_READER):
            yield Step(f"{number} has a reader already", done)
            return
        read = number if self.has(Protection.READER_KEEPS_CONTAINER) else s.saved
        opened = done._replace(started=s.started | {number})
        if not s.needs(read):
            yield Step(f"the reader of {number} finds nothing to read", opened)
        elif s.reader == IDLE:
            follow = Place("follow", container=read)
            yield Step(f"the reader of {number} follows", opened._replace(reader=follow))
        elif s.reader.container == read:
            yield Step(f"{number} gets a second reader", opened._replace(two_readers=True))
        if s.thread_failures:
            fewer = done._replace(thread_failures=s.thread_failures - 1)
            yield Step(f"the reader of {number} cannot start", fewer)

    def checks_readers(self, s: State) -> Iterator[Step]:
        match s.check.at:
            case "idle":
                begun = s._replace(check=Place("list"), noted=s.started)
                missing = s.session == "running" and not s.ending and s.saved not in s.started
                if missing and self.has(Protection.MISSING_READERS_START):
                    yield Step("the reader check notes the started readers", begun)
                elif s.checks:
                    fewer = begun._replace(checks=s.checks - 1)
                    label = "a reader check notes the started readers"
                    yield Step(label, fewer, optional=True)
            case "list":
                seen = s.saved if s.session == "running" else 0
                listed = s._replace(check=Place("forget", container=seen))
                yield Step(f"the reader check sees {seen}", listed)
            case "forget":
                noted = s.noted if self.has(Protection.READERS_NOTED_FIRST) else s.started
                kept = s.started - (noted - {s.check.container})
                place = s.check._replace(at="start") if s.check.container else IDLE
                forgot = s._replace(started=kept, noted=frozenset(), check=place)
                yield Step("the reader check forgets ended containers", forgot)
            case _:
                yield from self._starts_reader(s, s._replace(check=IDLE), s.check.container)

    def reads(self, s: State) -> Iterator[Step]:
        number = s.reader.container
        if s.reader == IDLE:
            return
        yields = self.has(Protection.READER_YIELDS) and s.cancels
        if not s.needs(number) or s.ending:
            yield Step("the reader stops reading", s._replace(reader=IDLE))
        elif not s.turn and not yields:
            for state in ("waiting", "paused", "completed"):
                label = f"the turn ends: {state}"
                yield Step(label, s._replace(ending=state, reader=IDLE), optional=True)

    def stops(self, s: State) -> Iterator[Step]:
        match s.stop.at:
            case "idle" if s.session == "running":
                claim = Place("claim", container=s.saved)
                yield Step("a stop begins", s._replace(stop=claim), optional=True)
            case "claim" if s.turn != "ending":
                yield from self._decides_to_stop(s)
            case _:
                return

    def _decides_to_stop(self, s: State) -> Iterator[Step]:
        over = s._replace(stop=DONE)
        same = s.stop.container == s.saved
        if s.turn:
            yield Step("the stop waited too long", over)
        elif s.session != "running" or s.cancels or s.ending:
            yield Step("the stop comes too late", over)
        elif not same and self.has(Protection.END_NAMES_CONTAINER):
            yield Step("the stop is about an old container", over)
        else:
            saved = over._replace(ending="failed", ended_another=not same)
            yield Step("the stop is saved", saved)

    def carries_out_end(self, s: State) -> Iterator[Step]:
        tried = s._replace(end=IDLE, turn="")
        match s.end.at:
            case "idle" if s.ending and not s.turn:
                todo = self.all_of_session(s)
                place = Place("clean" if todo else "write", todo, s.ending)
                yield Step("the end is carried out", s._replace(end=place, turn="ending"))
            case "clean":
                write = s._replace(end=Place("write", (), s.end.then))
                yield from self.work(s, "end", write, tried)
            case "write" if not s.ending and self.has(Protection.END_YIELDS):
                yield Step("the end leaves the session to the cancel", tried)
            case "write":
                over = tried._replace(session=s.end.then, ending="")
                yield Step(f"the end writes {s.end.then}", over)
                if s.save_failures:
                    left = tried._replace(save_failures=s.save_failures - 1)
                    yield Step("the end cannot be saved", left)
            case _:
                return

    def cancels(self, s: State, actor: str) -> Iterator[Step]:
        place: Place = getattr(s, actor)
        match place.at:
            case "idle" if s.cancels:
                yield Step(f"{actor} is sent again", s._replace(**{actor: DONE}), optional=True)
            case "idle" if s.session not in FINAL:
                accepted = s.answers | {"accepted"}
                sent = s._replace(**{actor: Place("claim")}, cancels=1, answers=accepted, ending="")
                yield Step(f"{actor} is accepted", sent, optional=True)
            case "claim":
                yield from self._claims(s, actor)
            case "clean":
                write = s._replace(**{actor: Place("write")})
                yield from self.work(s, actor, write, _tried(s, actor))
            case "write":
                ended = _answered(s, actor, "cancelled")._replace(turn="", session="cancelled")
                yield Step(f"{actor} writes cancelled", ended)
                if s.save_failures:
                    left = _tried(s, actor)._replace(save_failures=s.save_failures - 1)
                    yield Step(f"{actor} cannot save", left)
            case _:
                return

    def _claims(self, s: State, actor: str) -> Iterator[Step]:
        if s.turn == "ending" or (s.turn and self.has(Protection.CANCEL_WAITS)):
            return
        if s.session in FINAL:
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
            and not s.container(number).removed
            and (
                s.container(number).agent
                or not s.container(number).started
                or (proxies and s.container(number).proxy)
            )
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

    def ended(self, s: State) -> Todo:
        return tuple(
            (number, kind)
            for number in s.numbers()
            if not s.container(number).agent and not s.container(number).removed
            for kind in ("proxy", "remove")
        )

    def removes(self, s: State) -> Iterator[Step]:
        takes_turns = self.has(Protection.REMOVAL_TAKES_TURNS)
        reading = s.session in {"provisioning", "running"}
        rest = s._replace(removal=IDLE, turn="" if s.turn == "removal" else s.turn)
        if s.removal.todo:
            yield from self.work(s, "removal", rest, rest)
        elif s.removal.at == "look":
            todo = () if takes_turns and reading else self.ended(s)
            looked = s._replace(removal=Place("remove", todo)) if todo else rest
            yield Step("the removal lists the containers", looked)
        elif not reading and self.ended(s):
            if not takes_turns:
                yield Step("the removal begins", s._replace(removal=Place("look")))
            elif not s.turn and not s.cancels:
                begun = s._replace(removal=Place("look"), turn="removal")
                yield Step("the removal begins", begun)

    def exits(self, s: State) -> Iterator[Step]:
        number = len(s.containers)
        if number and s.container(number).agent:
            exited = s.with_container(number, s.container(number)._replace(agent=False))
            yield Step(f"{number} exits", exited, optional=True)

    def fetches(self, s: State) -> Iterator[Step]:
        if s.fetch.todo:
            fetched = s._replace(fetch=DONE)
            gave_up = DONE if s.fetches else IDLE
            yield from self.work(s, "fetch", fetched, s._replace(fetch=gave_up, fetches=1))
        elif s.fetch == IDLE and s.session in FINAL:
            todo = self.all_of_session(s)
            yield Step("the fetch begins", s._replace(fetch=Place("clean", todo) if todo else DONE))

    def breaks(self, s: State) -> Iterator[Step]:
        if s.outages and s.session == "running" and not s.turn and not s.ending:
            left = s._replace(outages=s.outages - 1)
            if not s.cancels:
                yield Step("an outage pauses", left._replace(ending="paused"), optional=True)
            if s.reader.at == "follow":
                unread = left._replace(reader=IDLE, started=s.started - {s.reader.container})
                label = "an outage before the agent reports a session ends the reader"
                yield Step(label, unread, optional=True)
        if s.restarts:
            yield from self.restarts(s)

    def restarts(self, s: State) -> Iterator[Step]:
        restarted = partial(_restarted, forgets_cancels=not self.has(Protection.CANCEL_SAVED))
        yield Step("Nightdokk restarts", restarted(s), optional=True)
        if s.launch.at == "begin":
            container = s.container(s.launch.container)
            late = s.with_container(s.launch.container, container._replace(late=True))
            label = "Nightdokk restarts, and the start goes on"
            yield Step(label, restarted(late), optional=True)

    def recovers(self, s: State) -> Iterator[Step]:
        place, opened = s.recovery, s._replace(recovery=IDLE)
        match place.at:
            case "idle" | "given up":
                return
            case "look":
                follows_all = not self.has(Protection.UNSTARTED_NOT_FOLLOWED)
                last = s.containers[-1] if s.containers else None
                follows = last is not None and (last.agent or (follows_all and not last.started))
                found = len(s.containers) if follows else 0
                decide = Place("decide", container=found)
                yield Step(f"the recovery finds {found}", s._replace(recovery=decide))
            case "decide":
                yield from self._decides(s, place.container)
            case "clean":
                yield from self.work(s, "recovery", s._replace(recovery=Place("open")), opened)
            case _:
                late = (
                    not s.cancels
                    and opened.session == "running"
                    and opened.reader == opened.attach == IDLE
                )
                yield Step("the recovery is over", _runs(opened) if late else opened)
        if s.save_failures:
            again = Place("look" if self.has(Protection.RECOVERY_REPEATED) else "given up")
            left = s._replace(recovery=again, save_failures=s.save_failures - 1)
            yield Step("the recovery is cut off", left)

    def _decides(self, s: State, found: int) -> Iterator[Step]:
        decided = s
        yields = self.has(Protection.RECOVERY_YIELDS) and s.cancels
        if s.session == "provisioning" and not yields:
            session, saved = ("running", found) if found else ("failed", s.saved)
            decided = s._replace(session=session, saved=saved)
        if decided.session == "running" and not self.has(Protection.READERS_AFTER_RECOVERY):
            decided = _runs(decided)
        todo = self.unneeded(decided)
        place = Place("clean", todo) if todo else Place("open")
        yield Step("the recovery decides", decided._replace(recovery=place))

    def refuses_reader(self, s: State) -> Iterator[Step]:
        if s.reader.at == "follow" and s.session == "running":
            paused = s._replace(ending="paused", reader=IDLE, changed_early=True)
            yield Step("the reader finds no Podman and pauses the session", paused)

    def steps(self, s: State) -> Iterator[Step]:
        for step in self.all_steps(s):
            kept = step.state.session in {s.session, "cancelled"}
            broken = s.changed_waiting or (s.cancels > 0 and not kept)
            yield step._replace(state=step.state._replace(changed_waiting=broken))

    def all_steps(self, s: State) -> Iterator[Step]:
        if s.recovery == IDLE:
            yield from self.usual_steps(s)
            return
        yield from self.recovers(s)
        yield from self.refuses_reader(s)
        if self.has(Protection.RECOVERY_FIRST):
            yield from self.starts_late(s)
            yield from self.exits(s)
            if s.restarts:
                yield from self.restarts(s)
            return
        for step in self.usual_steps(s):
            changed = (step.state.session, step.state.saved) != (s.session, s.saved)
            yield step._replace(state=step.state._replace(changed_early=changed))

    def usual_steps(self, s: State) -> Iterator[Step]:
        yield from self.launches(s)
        yield from self.starts_late(s)
        yield from self.saves_failed_start(s)
        yield from self.attaches(s)
        yield from self.checks_readers(s)
        yield from self.reads(s)
        for actor in ("first", "second"):
            yield from self.cancels(s, actor)
        yield from self.stops(s)
        yield from self.carries_out_end(s)
        yield from self.cleans(s)
        yield from self.removes(s)
        yield from self.exits(s)
        yield from self.fetches(s)
        yield from self.breaks(s)


def _answered(s: State, actor: str, answer: str) -> State:
    return s._replace(
        **{actor: DONE}, cancels=s.cancels - 1, answers=s.answers | frozenset({answer})
    )


def _tried(s: State, actor: str) -> State:
    return s._replace(**{actor: Place("claim")}, turn="")


def _runs(s: State) -> State:
    running = s._replace(session="running")
    nobody_else_starts_readers = not s.checks and not s.thread_failures and s.check == IDLE
    if nobody_else_starts_readers and s.reader == IDLE:
        follow = Place("follow", container=s.saved)
        return running._replace(reader=follow, started=frozenset({s.saved}))
    return running._replace(attach=Place("start", container=s.saved))


def _restarted(s: State, *, forgets_cancels: bool) -> State:
    again = DONE if forgets_cancels else Place("claim")
    gone = {
        actor: again if getattr(s, actor) not in (IDLE, DONE) else getattr(s, actor)
        for actor in ("first", "second")
    }
    gone["stop"] = IDLE if s.stop == IDLE else DONE
    calm = dict.fromkeys(("launch", "attach", "check", "reader", "end", "cleanup", "removal"), IDLE)
    fetch = IDLE if s.fetch.todo else s.fetch
    cancels = 0 if forgets_cancels else s.cancels
    lost = s._replace(turn="", cancels=cancels, fetch=fetch, unsaved_start=False)
    lost = lost._replace(recovery=Place("look"))
    forgotten = lost._replace(**gone, **calm, started=frozenset(), noted=frozenset())
    return forgotten._replace(restarts=s.restarts - 1)


def broken_guarantees(s: State, *, settled: bool) -> Iterator[str]:
    agents = {number for number in s.numbers() if s.container(number).agent}
    if "cancelled" in s.answers and (s.session != "cancelled" or agents):
        yield "after a successful cancel no container runs"
    if "lost" in s.answers or (s.cancels and s.session in FINAL):
        yield "a cancel never loses"
    if any(s.needs(number) and not s.container(number).started for number in s.numbers()):
        yield "a session never follows a container that never started"
    if any(s.needs(number) for number, _ in s.cleanup.todo):
        yield "the cleanup never stops a container that is needed"
    if any(s.needs(number) and s.container(number).removed for number in s.numbers()):
        yield "the log of a running session is never removed"
    if s.two_readers:
        yield "a container never has two log readers"
    if s.stopped_unread:
        yield "a session that nobody reads is not stopped as silent"
    yield from _broken_by_a_start(s)
    if any(container.reports > 1 for container in s.containers):
        yield "refused hosts are reported once"
    if settled:
        yield from _broken_in_the_end(s)


def _broken_by_a_start(s: State) -> Iterator[str]:
    if s.changed_early:
        yield "after a restart only the recovery changes a session until it is over"
    if s.run_failed and s.session not in FINAL:
        yield "a failed workflow run has no step that can still run"
    if s.ended_another:
        yield "an end is saved only for the container it was decided on"
    if (s.ending and s.cancels) or (s.ending and s.session != "running"):
        yield "a saved end is replaced by a cancel or carried out"
    if s.changed_waiting:
        yield "a session keeps its state while a cancel waits"
    if s.failed_under_way:
        yield "a start that is under way is never failed"


def _broken_in_the_end(s: State) -> Iterator[str]:
    if "accepted" in s.answers and s.session != "cancelled":
        yield "in the end an accepted cancel is carried out"
    unneeded = [number for number in s.numbers() if not s.needs(number)]
    if any(s.container(number)[:2] != (False, False) for number in unneeded):
        yield "in the end no unneeded container or proxy runs"
    if s.session != "running" and any(_left_over(container) for container in s.containers):
        yield "in the end each container is reported and removed"
    if s.session == "running" and s.reader == IDLE:
        yield "in the end a running session has a log reader"
    if s.turn or s.cancels or s.ending or s.session == "provisioning" or s.recovery != IDLE:
        yield "nothing waits for ever"


def _left_over(container: Container) -> bool:
    return not container.removed or (container.started and container.reports != 1)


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
