from collections.abc import Callable, Generator
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field
from datetime import timedelta
from itertools import count
from threading import Event, Thread, current_thread
from uuid import UUID, uuid4

import pytest

from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.endings import Endings
from nightdokk.app.failed_starts import UnsavedFailedStartError
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import NetworkBlockedPayload, Session, StopKind
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerSpec,
    NodeTimeoutError,
    NodeUnavailableError,
)
from nightdokk.core.state_machine import TERMINAL_STATES, InvalidTransitionError, SessionState
from support import Lifecycle, database_refuses

LET_THE_OTHER_BLOCK_SECONDS = 0.02


@dataclass
class Order:
    point: int
    refuses_new_stops: bool
    interrupt: Callable[[], None] = lambda: None
    reached: int = 0
    armed: bool = False
    holds_the_database: bool = False
    alive: set[str] = field(default_factory=set[str])
    started: set[str] = field(default_factory=set[str])
    owner: Thread | None = None
    other: Thread | None = None
    other_is_on_its_way: Event = field(default_factory=Event)

    def _run_the_other(self) -> None:
        try:
            self.interrupt()
        finally:
            self.other_is_on_its_way.set()

    def pause(self) -> None:
        if not self.armed or self.holds_the_database or current_thread() is not self.owner:
            return
        self.reached += 1
        if self.reached == self.point:
            self.other = Thread(target=self._run_the_other)
            self.other.start()
            assert self.other_is_on_its_way.wait(5)
            self.other.join(LET_THE_OTHER_BLOCK_SECONDS)

    @contextmanager
    def holding_the_database(self) -> Generator[None]:
        if self.holds_the_database or current_thread() is not self.owner:
            yield
            return
        self.holds_the_database = True
        try:
            yield
        finally:
            self.holds_the_database = False

    def run(self, action: Callable[[], None]) -> bool:
        self.owner, self.armed = current_thread(), True
        action()
        self.armed = False
        if self.other is None:
            return False
        self.other.join(20)
        assert not self.other.is_alive(), "blocked for ever"
        return True


class Orders:
    current: Order

    def __init__(self, lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch) -> None:
        execution = lifecycle[2]
        start, stop = execution.start_container, execution.stop_container
        release, inspect = execution.release_network, execution.inspect_container
        transaction = SqliteSessionRepository.stream_transaction

        def start_container(spec: ContainerSpec) -> str:
            self.current.pause()
            container = start(spec)
            self.current.alive.add(container)
            if self.current.armed:
                self.current.started.add(container)
            self.current.pause()
            return container

        def stop_container(container_id: str) -> None:
            self.current.pause()
            order = self.current
            if order.armed and order.refuses_new_stops and container_id in order.started:
                raise NodeTimeoutError
            stop(container_id)
            self.current.alive.discard(container_id)
            self.current.pause()

        def release_network(container_id: str) -> NetworkBlockedPayload | None:
            self.current.pause()
            return release(container_id)

        def inspect_container(container_id: str) -> ContainerInfo:
            self.current.pause()
            return inspect(container_id)

        @contextmanager
        def stream_transaction(repository: SqliteSessionRepository) -> Generator[None]:
            self.current.pause()
            with transaction(repository), self.current.holding_the_database():
                yield
            self.current.pause()

        monkeypatch.setattr(execution, "start_container", start_container)
        monkeypatch.setattr(execution, "stop_container", stop_container)
        monkeypatch.setattr(execution, "release_network", release_network)
        monkeypatch.setattr(execution, "inspect_container", inspect_container)
        monkeypatch.setattr(SqliteSessionRepository, "stream_transaction", stream_transaction)
        for name in ("wait_for_launch", "wait_until_free"):
            self._watch(name, monkeypatch)

    def _watch(self, name: str, monkeypatch: pytest.MonkeyPatch) -> None:
        wait: Callable[[Endings, UUID], None] = getattr(Endings, name)

        def signal_and_wait(endings: Endings, session_id: UUID) -> None:
            if current_thread() is self.current.other:
                self.current.other_is_on_its_way.set()
            wait(endings, session_id)

        monkeypatch.setattr(Endings, name, signal_and_wait)


type Action = Callable[[Lifecycle, Session], object]


def start(lifecycle: Lifecycle, session: Session) -> object:
    return lifecycle[0].start(session, "hello")


def reply(lifecycle: Lifecycle, session: Session) -> object:
    service = lifecycle[0]
    question = service.get_session(session.id).question_id or 1
    return service.reply(session.id, question, "this file")


def resume(lifecycle: Lifecycle, session: Session) -> object:
    lifecycle[3].offset = timedelta(minutes=6)
    return lifecycle[0].resume_limit(session.id)


def read_log(lifecycle: Lifecycle, session: Session) -> object:
    return lifecycle[0].consume_logs(session.id)


def stop_stalled(lifecycle: Lifecycle, session: Session) -> object:
    return lifecycle[0].stop(session.id, StopKind.STALLED)


def fail_reading(lifecycle: Lifecycle, session: Session) -> object:
    return lifecycle[0].fail_reading(session.id, "cut off")


def record_outage(lifecycle: Lifecycle, session: Session) -> object:
    return lifecycle[0].hold_for_problem(session.id, SessionState.RUNNING, NodeUnavailableError())


def save_failed_start(lifecycle: Lifecycle, _: Session) -> object:
    return lifecycle[0].failed_starts.save_again()


def cancel(lifecycle: Lifecycle, session: Session) -> object:
    return lifecycle[0].cancel(session.id)


@dataclass(frozen=True)
class Situation:
    before: tuple[str, ...] | None
    lines: tuple[str, ...]
    action: Action
    exited: bool = False
    lost_start: bool = False


RUNNING = ("id\n",)
SITUATIONS = {
    "a first start": Situation(None, (), start),
    "a reply": Situation(("id\n", "wait\n"), (), reply),
    "a resume after a limit": Situation(("id\n", "quota\n"), (), resume),
    "a clean exit": Situation((), RUNNING, read_log, exited=True),
    "a finished turn": Situation((), ("id\n", "done\n"), read_log, exited=True),
    "a question": Situation((), ("id\n", "wait\n"), read_log),
    "a usage limit": Situation((), ("id\n", "quota\n"), read_log),
    "a stalled turn": Situation((), (), stop_stalled),
    "a log that cannot be read": Situation((), (), fail_reading),
    "an outage": Situation((), (), record_outage),
    "another cancel": Situation((), (), cancel),
    "a failed start that is saved again": Situation(None, (), save_failed_start, lost_start=True),
}


LAUNCHES = ("a first start", "a reply", "a resume after a limit")


@dataclass(frozen=True)
class Cell:
    name: str
    cancel_first: bool
    refuses_new_stops: bool = False

    def __str__(self) -> str:
        order = "after a cancel" if self.cancel_first else "before a cancel"
        return f"{self.name} {order}{' that cannot stop it' if self.refuses_new_stops else ''}"


CELLS = [
    *(Cell(name, cancel_first=False) for name in SITUATIONS),
    *(Cell(name, cancel_first=True) for name in SITUATIONS if name != "a first start"),
    *(Cell(name, cancel_first=False, refuses_new_stops=True) for name in LAUNCHES),
]


def _prepare(lifecycle: Lifecycle, situation: Situation, order: Order) -> Session:
    service, template, execution, clock, _ = lifecycle
    clock.offset = timedelta()
    identifier = uuid4()
    session = template.validated_copy(id=identifier, branch_name=f"nightdokk/{identifier}")
    if situation.lost_start:
        refused = SessionState.RUNNING, SessionState.FAILED
        with database_refuses(*refused), suppress(UnsavedFailedStartError):
            service.start(session, "hello")
        assert service.get_session(session.id).state is SessionState.PROVISIONING
    if situation.before is not None:
        service.start(session, "hello")
        if situation.before:
            execution.lines = list(situation.before)
            service.consume_logs(session.id)
    execution.lines = list(situation.lines)
    if situation.exited:
        order.alive.clear()
    return session


def _send_cancel(service: SessionService, session: Session) -> str:
    try:
        before = service.get_session(session.id).state
    except LookupError:
        return "unknown"
    try:
        service.cancel(session.id)
    except InvalidTransitionError:
        return "too late" if before in TERMINAL_STATES else "lost"
    except (NodeUnavailableError, NodeTimeoutError):
        return "refused"
    return "cancelled"


def _problem(
    service: SessionService, session: Session, order: Order, answers: list[str]
) -> str | None:
    ended = service.get_session(session.id)
    story = f"point {order.point}: {answers}, {ended.state}, running {sorted(order.alive)}"
    cancelled = ended.state is SessionState.CANCELLED and not order.alive
    if "lost" in answers or ("cancelled" in answers and not cancelled):
        return story
    if not order.alive <= {ended.container_id}:
        return story
    if ended.state not in TERMINAL_STATES:
        service.cancel(session.id)
        if order.alive:
            return f"{story}, then a second cancel left {sorted(order.alive)}"
    return None


@pytest.mark.parametrize("cell", CELLS, ids=str)
def test_a_cancel_wins_at_every_point_of(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, cell: Cell
) -> None:
    service, situation = lifecycle[0], SITUATIONS[cell.name]
    orders = Orders(lifecycle, monkeypatch)
    problems: list[str] = []
    points = 0
    for point in count(1):
        order = orders.current = Order(point, cell.refuses_new_stops)
        session = _prepare(lifecycle, situation, order)
        answers: list[str] = []

        def act(session: Session = session, answers: list[str] = answers) -> None:
            if situation.action is cancel:
                answers.append(_send_cancel(service, session))
                return
            with suppress(NodeUnavailableError, NodeTimeoutError, ValueError):
                situation.action(lifecycle, session)

        def send_cancel(session: Session = session, answers: list[str] = answers) -> None:
            answers.append(_send_cancel(service, session))

        first, order.interrupt = (send_cancel, act) if cell.cancel_first else (act, send_cancel)
        if not order.run(first):
            break
        points = point
        if (problem := _problem(service, session, order, answers)) is not None:
            problems.append(problem)
    assert points > 1
    assert problems == []
