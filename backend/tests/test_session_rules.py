import logging
import shutil
import sqlite3
from collections.abc import Callable, Generator, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, replace
from datetime import timedelta
from itertools import accumulate, count
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from demo.fakes import NOW, FakeProvider
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteActionRepository
from nightdokk.app import session_states
from nightdokk.app.background import BackgroundLoop
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.containers import SessionContainers
from nightdokk.app.failed_starts import FailedStarts, UnsavedFailedStartError
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.log_readers import LogReaders
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.recovery import UNFINISHED
from nightdokk.app.session_executor import SessionExecutor
from nightdokk.app.session_turns import SessionTurns
from nightdokk.app.sessions import SessionService
from nightdokk.app.stops import SessionArchivedError
from nightdokk.app.stream_files import OutputLine
from nightdokk.app.waiting_actions import WaitingActions
from nightdokk.core.models import Recovery, Session
from nightdokk.core.ports import (
    ContainerInfo,
    ContainerNotStoppedError,
    NodeUnavailableError,
    ProviderEvent,
    RateLimitEvent,
)
from nightdokk.core.state_machine import InvalidTransitionError, SessionState, transition
from session_world import FINISHED, Output, TurnPodman, World
from support import create_session
from turns import Failure, StuckError, TurnLock, Turns, Worker

type Act = Callable[[World], object]

REFUSED = (NodeUnavailableError, ContainerNotStoppedError, sqlite3.OperationalError)
EXPECTED = (*REFUSED, RuntimeError, OSError, ValueError, UnsavedFailedStartError)
ENDED = ("completed", "failed", "cancelled")

MOVES: dict[str | None, tuple[str, ...]] = {
    None: ("provisioning",),
    "provisioning": ("running", "failed", "cancelled"),
    "running": ("waiting_input", "paused_limit", *ENDED),
    "waiting_input": ("running", "failed", "cancelled"),
    "paused_limit": ("running", "failed", "cancelled"),
    "completed": (),
    "failed": (),
    "cancelled": (),
}


def _start(world: World) -> None:
    world.service.start(world.session, "hello")


def _reply(world: World) -> None:
    question = world.service.get_session(world.session.id).question_id or 1
    world.service.reply(world.session.id, question, "this file")


def _cancel(world: World) -> None:
    answer = world.requests.cancel(world.session.id)
    kept = answer.is_closing or answer.archived_at or answer.state == "cancelled"
    assert kept, "a cancel was answered and forgotten"


def _archive(world: World) -> None:
    answer = world.requests.archive(world.session.id)
    assert answer.archiving or answer.archived_at, "an archive was answered and forgotten"


ACTIONS: dict[str, Act] = {
    "start": _start,
    "reply": _reply,
    "cancel": _cancel,
    "archive": _archive,
    "read log": World.read_logs,
    "background work": World.work_in_background,
}


def _new(_: World) -> None:
    return None


def _stalled(world: World) -> None:
    _start(world)
    for _ in range(20):
        world.scheduler.tick()
        world.pass_time(timedelta(minutes=1))


def _waiting(world: World) -> None:
    world.podman.next_outputs.insert(0, Output(("id\n", "wait\n")))
    _start(world)
    world.read_logs()


def _paused(world: World) -> None:
    world.podman.next_outputs.insert(0, Output(("id\n", "quota\n")))
    _start(world)
    world.read_logs()
    world.pass_time(timedelta(minutes=10))


def _on_the_last_try(world: World) -> None:
    _paused(world)
    paused = world.service.get_session(world.session.id)
    world.sessions.update_session(paused.validated_copy(recovery=Recovery(failed_resumes=6)))


def _done(world: World) -> None:
    world.podman.next_outputs.insert(0, FINISHED)
    _start(world)
    world.read_logs()


@dataclass(frozen=True)
class Situation:
    prepare: Act
    state: str | None
    actions: tuple[str, ...]


CLOSING = ("cancel", "archive")
SITUATIONS = {
    "new": Situation(_new, None, ("start", "background work", *CLOSING)),
    "running": Situation(_start, "running", ("read log", "background work", "reply", *CLOSING)),
    "stalled": Situation(_stalled, "running", ("background work", "read log", *CLOSING)),
    "waiting": Situation(_waiting, "waiting_input", ("reply", "background work", *CLOSING)),
    "paused": Situation(_paused, "paused_limit", ("background work", *CLOSING)),
    "on the last try": Situation(_on_the_last_try, "paused_limit", ("background work", *CLOSING)),
    "done": Situation(_done, "completed", ("background work", "archive")),
}
OUTAGE = range(1, 11)
REPEATED = ("reply", *CLOSING)

ASKS = Output(("id\n", "wait\n"))
REACHES_A_LIMIT = Output(("id\n", "quota\n"))
OUTPUTS = (
    FINISHED,
    Output(("id\n", "progress\n")),
    Output(("id\n",), exit_code=1),
    Output(("id\n",), exit_code=137),
    Output((), exit_code=1),
    ASKS,
    REACHES_A_LIMIT,
    Output(("id\n", "flaky\n")),
    Output(("signed out\n",)),
    Output(("id\n", "signed out\n")),
    Output(("x" * 70,)),
)


@dataclass(frozen=True)
class Case:
    situation: str
    actions: tuple[str, ...]
    output: Output = FINISHED
    switches: tuple[int, ...] = ()
    failures: tuple[Failure, ...] = ()
    crash: int | None = None


class Trial:
    def __init__(self, case: Case, folder: Path, patch: pytest.MonkeyPatch) -> None:
        self.turns = Turns(
            self._after_step, switches=case.switches, failures=case.failures, crash=case.crash
        )
        self.world = World(folder, self.turns, patch)
        self._case = case
        self._state: str | None = None
        self._closing_waits = False
        self._archived = False
        self._before: dict[int, str | None] = {}
        self._workers: list[Worker] = []

    def _after_step(self, worker: Worker) -> None:
        if worker.at_step not in ("begin", "not created", "read"):
            self._before.setdefault(id(worker), self._state)
        self._check_now()

    def _is_unfinished(self) -> bool:
        if self._state != "failed":
            return False
        return self.world.sessions.get_session(self.world.session.id).error_message == UNFINISHED

    def _check_now(self) -> None:
        before, self._state = self._state, self.world.state()
        running = self.world.podman.running()
        ran = self.world.podman.launched()
        assert self._state != "completed" or ran, "a session completed that never ran"
        assert ran or not self._is_unfinished(), "a session that never ran stopped at work"
        assert self._state in (before, *MOVES[before]), f"moved from {before} to {self._state}"
        assert len(running) <= 1, "two containers of one session run at once"
        assert self._state != "cancelled" or not running, "a cancelled session still runs"
        cancels, archives = self.world.saved("cancel"), self.world.saved("archive")
        lost = "waiting" in cancels and self._state in ENDED
        assert not lost, f"a session became {self._state} while its cancel waits"
        kept = not self._closing_waits or self._state in (before, "cancelled")
        assert kept, f"moved from {before} to {self._state} while a cancel or an archive waited"
        self._closing_waits = "waiting" in cancels + archives
        assert len(cancels) <= 1, "a second cancel was saved"
        assert len(archives) <= 1, "a second archive was saved"
        waits = self.world.endings_that_wait()
        assert not waits or self._state == "running", f"an end waits while {self._state}"
        assert "carried_out" not in cancels or self._state == "cancelled", "a cancel is half saved"
        closed = "carried_out" in cancels + archives
        assert closed or self._state != "cancelled", "a session was cancelled by nobody"
        self._check_the_archive(before, running, archives)

    def _check_the_archive(
        self, before: str | None, running: list[str], archives: tuple[str, ...]
    ) -> None:
        was_archived, self._archived = self._archived, self.world.is_archived()
        assert self._archived == ("carried_out" in archives), "an archive is half saved"
        assert not was_archived or self._archived, "an archived session came back"
        assert not was_archived or self._state == before, "an archived session changed"
        works = running or self._state in ("provisioning", "running")
        assert not self._archived or not works, "an archived session still works"
        assert "replaced" not in archives, "an archive was replaced"

    def _wait_until_created(self) -> bool:
        others = [one for one in self._workers if one.name == "start"]
        self.turns.pause(
            "not created", lambda: self._state is not None or all(one.done for one in others)
        )
        return self._state is not None

    def _act(self, name: str) -> None:
        if name == "start" or self._wait_until_created():
            ACTIONS[name](self.world)

    def run(self) -> None:
        situation = SITUATIONS[self._case.situation]
        self.world.podman.next_outputs = [self._case.output]
        situation.prepare(self.world)
        self._state = self.world.state()
        assert self._state == situation.state
        self._race()
        for worker in self._workers:
            self._check_answer(worker)
        if self.turns.crashed:
            self._restart_while_podman_goes_away(answers=((self._case.crash or 1) - 1) % 6)
        self._check_nothing_waits_for_ever()

    def _restart_while_podman_goes_away(self, answers: int) -> None:
        before, kept = self._state, self.world.podman.kept()
        self.world.podman.answers_left = answers
        self.world.restart_nightdokk()
        self._check_now()
        if answers == 0:
            for _ in range(3):
                self.world.pass_time(timedelta(minutes=1))
                self.world.work_in_background()
                self.world.read_logs()
            assert self._state == self.world.state() == before, "changed before the recovery"
            assert self.world.podman.kept() == kept, "cleaned up before the recovery"
        self.world.podman.answers_left = None

    def _race(self) -> None:
        self._workers.extend(
            self.turns.add(name, lambda name=name: self._act(name)) for name in self._case.actions
        )
        self.world.racing = True
        self.turns.run()
        self.world.racing = False

    def _check_answer(self, worker: Worker) -> None:
        error = worker.error
        assert error is None or isinstance(error, EXPECTED), repr(error)
        if worker.name not in CLOSING or worker.abandoned or self._state is None:
            return
        if error is None:
            saved = self.world.saved("cancel") + self.world.saved("archive")
            assert saved, f"an accepted {worker.name} was not saved"
        elif isinstance(error, SessionArchivedError):
            assert worker.name == "cancel" and self._archived, "refused without an archive"
        elif isinstance(error, InvalidTransitionError):
            assert worker.name == "cancel", "an archive was refused"
            assert self._state in ENDED, f"a cancel was refused while {self._state}"
        else:
            assert isinstance(error, REFUSED), repr(error)
            assert worker.failures, f"{worker.name} was refused although nothing failed: {error!r}"

    def _succeeded(self, worker: Worker) -> bool:
        return worker.error is None and not worker.abandoned

    def _check_the_work_is_done(self) -> None:
        name, actions = self._case.situation, self._case.actions
        closes = set(CLOSING) & set(actions)
        launches = 1 if name in ("new", "running", "done") else 2
        assert self.world.podman.launched() <= launches, "a task was started again"
        for worker in self._workers:
            alone = name == "waiting" and actions.count("reply") == 1 and not closes
            if worker.name == "start" or (worker.name == "reply" and alone):
                assert worker.error is None, f"{worker.name} was refused: {worker.error!r}"
        if not closes and name != "stalled":
            unanswered = name == "waiting" and "reply" not in actions
            expected = "waiting_input" if unanswered else "completed"
            assert self._state == expected, f"a healthy session ended as {self._state}"

    def _is_undisturbed(self) -> bool:
        case = self._case
        return case.output == FINISHED and not case.failures and case.crash is None

    def _podman_only_cut_off_logs(self) -> bool:
        return all(name == "read log" for name, _ in self._case.failures)

    def _check_the_limit_is_kept(self) -> None:
        if "quota\n" not in self.world.podman.printed():
            return
        assert self.world.paused_for_a_limit(), "a limit of the agent was lost"
        if self._case.situation in ("new", "running"):
            assert self._state == "completed", f"after a limit the session is {self._state}"

    def _check_nothing_waits_for_ever(self) -> None:
        for _ in range(5):
            self.world.pass_time(timedelta(hours=1))
            self.world.service.sign_ins.try_again("codex")
            for work in (World.work_in_background, World.read_logs):
                work(self.world)
                self._check_now()
        rests = self._archived or self._state in (None, "waiting_input", *ENDED)
        assert rests, f"stays {self._state} for ever"
        assert not self.world.podman.kept(), f"a container is left while {self._state}"
        assert not self._closing_waits, "a cancel or an archive waits for ever"
        assert not self.world.endings_that_wait(), "an end waits for ever"
        accepted = [one for one in self._workers if one.name == "reply" and self._succeeded(one)]
        assert len(accepted) <= self.world.questions(), "one question accepted two answers"
        if not set(CLOSING) & set(self._case.actions) and self._podman_only_cut_off_logs():
            asked = self.world.podman.printed().count("wait\n")
            assert self.world.questions() == asked, "a question of the agent was lost"
            self._check_the_limit_is_kept()
        if self._is_undisturbed():
            self._check_the_work_is_done()
        if self._state == "waiting_input" and not self._archived:
            _cancel(self.world)
            self.world.read_logs()
            self._check_now()
            assert self._state == "cancelled", f"after a cancel the session is {self._state}"


@pytest.fixture(scope="module")
def empty_database(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("empty")
    database = Database(folder / "empty.db")
    database.migrate()
    create_session(database, folder)
    database.compact()
    database.close()
    return folder / "empty.db"


@pytest.fixture(autouse=True)
def _no_logs() -> Iterator[None]:
    logging.disable()
    yield
    logging.disable(logging.NOTSET)


def _try(case: Case, empty_database: Path) -> Turns:
    with TemporaryDirectory() as folder, pytest.MonkeyPatch.context() as patch:
        shutil.copy(empty_database, Path(folder) / "world.db")
        trial = Trial(case, Path(folder), patch)
        try:
            trial.run()
        except (AssertionError, StuckError) as exc:
            exc.add_note("\n".join([str(case), *trial.turns.trace]))
            raise
        finally:
            trial.world.close()
    return trial.turns


PAIRS = [
    (name, (first, second))
    for name, situation in SITUATIONS.items()
    for first in situation.actions
    for second in situation.actions
    if first != second or first in REPEATED
]
ALONE = [
    (name, (action,))
    for name, situation in SITUATIONS.items()
    for action in situation.actions
    if situation.state is not None or action == "start"
]


def _try_every_order(case: Case, empty_database: Path) -> None:
    for point in count(1):
        if _try(replace(case, switches=(point,)), empty_database).steps <= point:
            return


def _try_every_two_switches(case: Case, empty_database: Path) -> None:
    for first in count(1):
        for second in count(first + 1):
            if _try(replace(case, switches=(first, second)), empty_database).steps <= second:
                break
        if _try(replace(case, switches=(first,)), empty_database).steps <= first:
            return


def _try_failures(case: Case, empty_database: Path) -> None:
    calls = _try(case, empty_database).calls
    for name in {name for name, _ in calls}:
        _try(replace(case, failures=tuple((name, n) for n in OUTAGE)), empty_database)
    for first in calls:
        after = _try(replace(case, failures=(first,)), empty_database).calls
        for second in after[after.index(first) + 1 :]:
            _try(replace(case, failures=(first, second)), empty_database)


def _try_every_crash(case: Case, empty_database: Path) -> None:
    for point in count(1):
        if not _try(replace(case, crash=point), empty_database).crashed:
            return


@pytest.mark.parametrize(("situation", "actions"), PAIRS)
def test_the_rules_hold_in_every_order_of_two_actions(
    situation: str, actions: tuple[str, ...], empty_database: Path
) -> None:
    _try_every_order(Case(situation, actions), empty_database)


def test_a_cancel_wins_over_an_end_in_every_order_of_two_switches(empty_database: Path) -> None:
    _try_every_two_switches(Case("running", ("read log", "cancel")), empty_database)


@pytest.mark.parametrize(("situation", "actions"), ALONE)
def test_the_rules_hold_when_any_two_calls_fail(
    situation: str, actions: tuple[str, ...], empty_database: Path
) -> None:
    _try_failures(Case(situation, actions), empty_database)


@pytest.mark.parametrize(("situation", "actions"), [*ALONE, *PAIRS])
def test_the_rules_hold_when_nightdokk_stops_at_any_moment(
    situation: str, actions: tuple[str, ...], empty_database: Path
) -> None:
    _try_every_crash(Case(situation, actions), empty_database)


@pytest.mark.parametrize("output", [ASKS, REACHES_A_LIMIT])
def test_a_stop_of_nightdokk_loses_no_question_or_pause(
    output: Output, empty_database: Path
) -> None:
    _try_every_crash(Case("new", ("start",), output=output), empty_database)


def _try_every_cut_off_log(case: Case, empty_database: Path) -> None:
    reads = [call for call in _try(case, empty_database).calls if call[0] == "read log"]
    assert reads, "no log was read"
    for _, first in reads:
        for more in range(3):
            cut_off = tuple(("read log", first + n) for n in range(more + 1))
            _try(replace(case, failures=cut_off), empty_database)


@pytest.mark.parametrize(
    "output",
    [ASKS, REACHES_A_LIMIT, Output(("a warning\n", "id\n", "a warning\n", "wait\n"))],
    ids=["asks", "reaches a limit", "prints other text"],
)
def test_a_log_cut_off_while_podman_answers_loses_no_question_or_pause(
    output: Output, empty_database: Path
) -> None:
    _try_every_cut_off_log(Case("new", ("start",), output=output), empty_database)


def _recovers_until_podman_goes_away(answers: int, empty_database: Path) -> bool:
    with TemporaryDirectory() as folder, pytest.MonkeyPatch.context() as patch:
        shutil.copy(empty_database, Path(folder) / "world.db")
        world = World(Path(folder), Turns(lambda _: None), patch)
        try:
            _start(world)
            running = world.service.get_session(world.session.id)
            world.sessions.update_session(
                running.validated_copy(state=SessionState.FAILED, archived_at=NOW)
            )
            log = world.service.artifact_directory(world.session.id) / "stream.jsonl"
            log.write_text("id\n", encoding="utf-8")
            world.start_nightdokk()
            world.podman.answers_left = answers
            try:
                world.recover()
            except (NodeUnavailableError, RuntimeError):
                assert not world.has_reader_jobs(), (
                    "a log is compressed before the recovery is over"
                )
                return False
            assert world.has_reader_jobs(), "the leftover log is not compressed"
            assert world.podman.answers_left >= 0, "the recovery ended without Podman"
            assert not world.podman.running(), "the leftover container still runs"
            return True
        finally:
            world.close()


def test_a_recovery_is_over_only_if_podman_answered_to_its_end(empty_database: Path) -> None:
    recovered = [_recovers_until_podman_goes_away(n, empty_database) for n in range(20)]
    assert not recovered[0]
    assert recovered[-1]


def _reads_a_live_container(
    output: Output, answers: int | None, empty_database: Path
) -> tuple[str | None, int]:
    with TemporaryDirectory() as folder, pytest.MonkeyPatch.context() as patch:
        shutil.copy(empty_database, Path(folder) / "world.db")
        world = World(Path(folder), Turns(lambda _: None), patch)
        try:
            world.podman.next_outputs = [output]
            _start(world)
            world.podman.answers_left = answers
            world.read_logs()
            world.podman.answers_left = None
            world.pass_time(timedelta(minutes=1))
            world.work_in_background()
            world.read_logs()
            return world.state(), world.podman.launched()
        finally:
            world.close()


@pytest.mark.parametrize(
    ("output", "state"),
    [
        (FINISHED, "completed"),
        (ASKS, "waiting_input"),
        (Output(("a warning\n", "id\n", "wait\n")), "waiting_input"),
        (Output(()), "failed"),
        (Output((), exit_code=1), "failed"),
    ],
    ids=["finished", "asks", "prints other text", "says nothing", "fails"],
)
def test_an_outage_before_the_agent_reports_a_session_changes_nothing(
    output: Output, state: str, empty_database: Path
) -> None:
    assert _reads_a_live_container(output, None, empty_database) == (state, 1)
    before_the_id = output.lines.index("id\n") + 1 if "id\n" in output.lines else 5
    for answers in range(before_the_id):
        assert _reads_a_live_container(output, answers, empty_database) == (state, 1), answers


def _reads_an_ended_container(
    output: Output, answers: int | None, empty_database: Path
) -> tuple[str | None, str | None, int]:
    with TemporaryDirectory() as folder, pytest.MonkeyPatch.context() as patch:
        shutil.copy(empty_database, Path(folder) / "world.db")
        turns = Turns(lambda _: None)
        world = World(Path(folder), turns, patch)

        def podman_returns(_: float) -> None:
            world.podman.answers_left = None

        try:
            world.podman.next_outputs = [output]
            _start(world)
            world.podman.finish("1")
            patch.setattr(turns, "sleep", podman_returns)
            world.start_nightdokk()
            world.recover()
            world.podman.answers_left = answers
            world.work_in_background()
            world.read_logs()
            world.podman.answers_left = None
            world.pass_time(timedelta(minutes=1))
            world.work_in_background()
            world.read_logs()
            error = world.service.get_session(world.session.id).error_message
            return world.state(), error, world.podman.launched()
        finally:
            world.close()


@pytest.mark.parametrize(
    ("output", "state"),
    [
        (FINISHED, "completed"),
        (ASKS, "waiting_input"),
        (Output(("id\n",), exit_code=1), "failed"),
        (Output((), exit_code=1), "failed"),
    ],
    ids=["finished", "asks", "failed", "says nothing"],
)
def test_an_outage_loses_no_output_of_a_container_that_ended_before_the_recovery(
    output: Output, state: str, empty_database: Path
) -> None:
    undisturbed = _reads_an_ended_container(output, None, empty_database)
    assert (undisturbed[0], undisturbed[2]) == (state, 1)
    for answers in range(16):
        assert _reads_an_ended_container(output, answers, empty_database) == undisturbed, answers


def test_a_recovered_session_is_read_only_once_podman_answers(
    empty_database: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    shutil.copy(empty_database, tmp_path / "world.db")
    world = World(tmp_path, Turns(lambda _: None), monkeypatch)
    try:
        _start(world)
        world.start_nightdokk()
        world.recover()
        world.podman.answers_left = 0
        for _ in range(3):
            world.work_in_background()
            world.read_logs()
            world.pass_time(timedelta(minutes=1))
        assert world.state() == "running"

        world.podman.answers_left = None
        world.work_in_background()
        world.read_logs()
        assert world.state() == "completed"
    finally:
        world.close()


@dataclass(frozen=True)
class Break:
    owner: object
    name: str
    instead: Callable[..., object]
    sweep: Callable[[Case, Path], None]
    case: Case
    found: str


def _nothing(*_: object) -> None:
    return None


def _stop_every_container(containers: SessionContainers, session: Session) -> None:
    containers.stop_all(session.id)


_parse = FakeProvider.parse_stream_line


def _miss_the_limit(provider: FakeProvider, line: str) -> tuple[ProviderEvent, ...]:
    events = _parse(provider, line)
    return tuple(event for event in events if not isinstance(event, RateLimitEvent))


_list = TurnPodman.list_managed_containers


def _call_every_container_started(podman: TurnPodman) -> list[ContainerInfo]:
    return [replace(found, started=True) for found in _list(podman)]


def _refuse(*_: object, **__: object) -> None:
    raise RuntimeError("refused")


def _fail_instead_of_completing(current: SessionState, target: SessionState) -> SessionState:
    transition(current, target)
    return SessionState.FAILED if target is SessionState.COMPLETED else target


@contextmanager
def _without_a_turn(*_: object) -> Generator[bool]:
    yield True


def _end_without_a_second_look(executor: SessionExecutor, session_id: UUID) -> Session:
    session = executor.sessions.get_session(session_id)
    if not session.ending:
        return session
    executor.containers.stop_all(session_id)
    current = executor.sessions.get_session(session_id)
    if current.ending:
        return executor.states.carry_out_ending(current)
    return executor.states.move(current, SessionState.COMPLETED)


BREAKS = {
    "every reply is refused": Break(
        SessionService,
        "reply",
        _refuse,
        _try_every_order,
        Case("waiting", ("reply",)),
        "reply was refused",
    ),
    "a finished task is not completed": Break(
        session_states,
        "transition",
        _fail_instead_of_completing,
        _try_every_order,
        Case("running", ("reply", "read log")),
        "a healthy session ended as failed",
    ),
    "a cancel is answered but not saved": Break(
        SqliteActionRepository,
        "save_closing",
        _nothing,
        _try_every_order,
        Case("running", ("cancel", "read log")),
        "a cancel was answered and forgotten",
    ),
    "a restart forgets the cancel": Break(
        WaitingActions,
        "carry_out_waiting",
        _nothing,
        _try_every_crash,
        Case("running", ("cancel",)),
        "stays running for ever",
    ),
    "an ending forgets the cancel": Break(
        SessionExecutor,
        "_carry_out_ending",
        _end_without_a_second_look,
        _try_every_two_switches,
        Case("running", ("read log", "cancel")),
        "a session became completed while its cancel waits",
    ),
    "a start does not wait for a cancel": Break(
        SessionTurns,
        "turn",
        _without_a_turn,
        _try_every_order,
        Case("new", ("start", "cancel")),
        "a cancelled session still runs",
    ),
    "an ending is never over": Break(
        SessionTurns,
        "_release",
        _nothing,
        _try_every_order,
        Case("new", ("start", "cancel")),
        "All wait|nothing can end this wait",
    ),
    "a cancel leaves the container": Break(
        SessionContainers,
        "stop_all",
        _nothing,
        _try_every_order,
        Case("running", ("cancel",)),
        "a cancelled session still runs",
    ),
    "a second reply does not wait": Break(
        TurnLock,
        "__enter__",
        _nothing,
        _try_every_order,
        Case("waiting", ("reply", "reply")),
        "one question accepted two answers",
    ),
    "the background stops a needed container": Break(
        SessionContainers,
        "stop_unneeded",
        _stop_every_container,
        _try_every_order,
        Case("running", ("read log", "background work")),
        "a healthy session ended as failed",
    ),
    "a failed start is not saved again": Break(
        FailedStarts,
        "save_again",
        _nothing,
        _try_failures,
        Case("new", ("start",)),
        "stays provisioning for ever",
    ),
    "a missing reader is not started again": Break(
        LogReaders,
        "start_missing",
        _nothing,
        _try_failures,
        Case("new", ("start",)),
        "stays running for ever",
    ),
    "a pause has no end": Break(
        LimitScheduler,
        "_resume_due",
        _nothing,
        _try_failures,
        Case("paused", ("background work",)),
        "stays paused_limit for ever",
    ),
    "a limit is missed": Break(
        FakeProvider,
        "parse_stream_line",
        _miss_the_limit,
        _try_every_crash,
        Case("new", ("start",), output=REACHES_A_LIMIT),
        "a limit of the agent was lost",
    ),
    "an error of Podman counts as output": Break(
        OutputLine,
        "is_surely_from_the_agent",
        lambda *_: True,
        _try_every_cut_off_log,
        Case("new", ("start",), output=ASKS),
        "a question of the agent was lost",
    ),
    "a restart does not look for sessions": Break(
        StartupReconciler,
        "reconcile",
        _nothing,
        _try_every_crash,
        Case("new", ("start",)),
        "stays provisioning for ever",
    ),
    "nothing waits for the recovery": Break(
        BackgroundLoop,
        "_recovers",
        lambda *_: True,
        _try_every_crash,
        Case("running", ("background work",)),
        "stays running for ever",
    ),
    "a leftover container is not stopped": Break(
        ContainerCleanup,
        "stop_unneeded",
        _nothing,
        _try_every_crash,
        Case("waiting", ("reply",)),
        "a container is left while waiting_input",
    ),
    "a restart follows a container that never started": Break(
        TurnPodman,
        "list_managed_containers",
        _call_every_container_started,
        _try_every_crash,
        Case("new", ("start",)),
        "a session that never ran stopped at work",
    ),
}


@pytest.mark.parametrize("broken", BREAKS.values(), ids=BREAKS)
def test_broken_code_breaks_a_rule(
    broken: Break, empty_database: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(broken.owner, broken.name, broken.instead)
    with pytest.raises((AssertionError, StuckError), match=broken.found):
        broken.sweep(broken.case, empty_database)


CALLS = (
    "create",
    "discard",
    "start",
    "report the start",
    "start a reader",
    "stop",
    "remove",
    "list",
    "ask podman",
    "release",
    "networks",
    "read log",
    "inspect",
    "clone",
    "fetch",
    "write",
    "save",
    "commit",
    "wait",
)
FAILURES = st.tuples(st.sampled_from(CALLS), st.integers(1, 3))


@st.composite
def cases(draw: st.DrawFn) -> Case:
    name = draw(st.sampled_from(sorted(SITUATIONS)))
    actions = SITUATIONS[name].actions
    chosen = draw(st.lists(st.sampled_from(actions), min_size=2, max_size=3))
    once = [act for n, act in enumerate(chosen) if act in REPEATED or act not in chosen[:n]]
    if name == "new" and "start" not in once:
        once.append("start")
    return Case(
        situation=name,
        actions=tuple(once),
        output=draw(st.sampled_from(OUTPUTS)),
        switches=tuple(accumulate(draw(st.lists(st.integers(1, 12), max_size=6)))),
        failures=tuple(sorted(draw(st.sets(FAILURES, max_size=3)))),
        crash=draw(st.none() | st.integers(1, 60)),
    )


@settings(max_examples=5 * settings().max_examples)
@given(case=cases())
def test_the_rules_hold_in_longer_stories(case: Case, empty_database: Path) -> None:
    _try(case, empty_database)
