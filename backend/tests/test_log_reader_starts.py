from collections.abc import Callable
from dataclasses import replace
from datetime import timedelta
from uuid import UUID

import pytest

from demo.fakes import FakeProvider
from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.log_readers import LogReaders
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import OrchestratorRunState, Session
from nightdokk.core.state_machine import SessionState
from support import (
    CancelDuringLaunch,
    Lifecycle,
    after_a_restart,
    cancel_now,
    log_readers,
    open_question,
    session_repositories,
    younger,
)
from test_orchestrator_runner import TWO_STEP_PIPELINE, LoggingNode, start_direct_run


def _run_reader(lifecycle: Lifecycle, lines: list[str]) -> SessionState:
    service, session, execution, _, _ = lifecycle
    execution.lines = lines
    (read,) = log_readers(service)
    log_readers(service).clear()
    read()
    return service.get_session(session.id).state


def test_a_new_session_a_reply_and_a_resume_each_start_one_reader(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle

    service.start(session, "hello")
    assert _run_reader(lifecycle, ["id\n", "wait\n"]) is SessionState.WAITING_INPUT

    service.reply(session.id, open_question(service, session.id), "go on")
    assert _run_reader(lifecycle, ["id\n", "quota\n"]) is SessionState.PAUSED_LIMIT

    clock.offset += timedelta(minutes=6)
    LimitScheduler(service, clock).tick()
    assert _run_reader(lifecycle, ["id\n", "done\n"]) is SessionState.COMPLETED
    assert len(execution.launched) == 3


def test_a_restart_starts_one_reader_for_a_container_that_still_runs(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    log_readers(service).clear()
    execution.running = True

    restarted = after_a_restart(service, stored_session[0])
    StartupReconciler(restarted, execution).reconcile()
    LimitScheduler(restarted, lifecycle[3]).tick()

    assert _run_reader(lifecycle, ["id\n", "done\n"]) is SessionState.COMPLETED


def test_each_reader_starts_only_if_podman_still_answers(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    service.start(younger(session), "hello")
    log_readers(service).clear()
    restarted = after_a_restart(service, stored_session[0])
    answers = iter([True, False])

    with monkeypatch.context() as patch:
        patch.setattr(execution, "is_available", lambda: next(answers))
        restarted.readers.start_missing()
    assert len(log_readers(restarted)) == 1

    restarted.readers.start_missing()
    assert len(log_readers(restarted)) == 2


def _refuse(*_: object) -> None:
    raise RuntimeError("refused")


def test_a_container_that_does_not_start_gets_no_reader(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    monkeypatch.setattr(execution, "start_container", _refuse)

    with pytest.raises(RuntimeError, match="refused"):
        service.start(session, "hello")

    assert log_readers(service) == []


def test_a_session_cancelled_during_its_launch_gets_no_reader(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    cancel = CancelDuringLaunch(service, execution, monkeypatch)
    service.start(session, "hello")
    cancel.thread.join(5)

    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert log_readers(service) == []


def test_the_reader_of_a_session_cancelled_before_it_reads_opens_no_log(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    cancel_now(service, session.id)
    opened: list[str] = []
    monkeypatch.setattr(execution, "stream_logs", opened.append)

    assert _run_reader(lifecycle, []) is SessionState.CANCELLED
    assert opened == []


class FailingThreads:
    def __init__(self, base: SessionService) -> None:
        self._spawn = base.host.spawn
        self.failing = True
        self.error: Exception = RuntimeError("can't start new thread")
        self.asked = 0

    def __call__(self, read: Callable[[], None]) -> None:
        self.asked += 1
        if self.failing:
            raise self.error
        self._spawn(read)


def _with_failing_threads(
    lifecycle: Lifecycle, database: Database
) -> tuple[SessionService, FailingThreads]:
    base = lifecycle[0]
    threads = FailingThreads(base)
    service = SessionService(
        repositories=session_repositories(database),
        host=replace(base.host, spawn=threads),
        providers={"codex": FakeProvider()},
        image="test-image",
    )
    return service, threads


def _pass_minutes(lifecycle: Lifecycle, scheduler: LimitScheduler, minutes: int) -> None:
    for _ in range(minutes * 2):
        lifecycle[3].offset += timedelta(seconds=30)
        scheduler.tick()


def test_a_session_without_a_reader_is_not_silent_until_its_reader_had_time(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    _, session, execution, clock, _ = lifecycle
    execution.running = True
    service, threads = _with_failing_threads(lifecycle, stored_session[0])
    scheduler = LimitScheduler(service, clock)
    service.start(session, "hello")
    _pass_minutes(lifecycle, scheduler, 45)

    threads.failing = False
    _pass_minutes(lifecycle, scheduler, 19)

    assert execution.stopped == []
    assert _run_reader(lifecycle, ["id\n", "done\n"]) is SessionState.COMPLETED


def test_a_session_whose_late_reader_stays_silent_is_stopped(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    _, session, execution, clock, _ = lifecycle
    execution.running = True
    service, threads = _with_failing_threads(lifecycle, stored_session[0])
    scheduler = LimitScheduler(service, clock)
    service.start(session, "hello")
    _pass_minutes(lifecycle, scheduler, 45)
    threads.failing = False

    _pass_minutes(lifecycle, scheduler, 21)

    stopped = service.get_session(session.id)
    assert stopped.stop is not None and stopped.stop.kind == "stalled"


@pytest.mark.parametrize("error", [RuntimeError("no thread"), MemoryError()])
def test_a_reader_that_keeps_failing_to_start_is_logged_once(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    caplog: pytest.LogCaptureFixture,
    error: Exception,
) -> None:
    service, threads = _with_failing_threads(lifecycle, stored_session[0])
    threads.error = error
    service.start(lifecycle[1], "hello")
    _pass_minutes(lifecycle, LimitScheduler(service, lifecycle[3]), 2)

    assert threads.asked == 5
    assert caplog.text.count("could not start") == 1


def test_a_reader_that_ends_unexpectedly_is_replaced(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    service.readers = LogReaders(service, service.host.spawn, _refuse)
    service.start(session, "hello")
    with monkeypatch.context() as patch:
        patch.setattr(execution, "stream_logs", _refuse)
        assert _run_reader(lifecycle, []) is SessionState.RUNNING

    LimitScheduler(service, clock).tick()

    assert _run_reader(lifecycle, ["id\n", "done\n"]) is SessionState.COMPLETED


def test_no_reader_is_started_again_for_a_session_that_has_ended(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, threads = _with_failing_threads(lifecycle, stored_session[0])
    service.start(lifecycle[1], "hello")
    cancel_now(service, lifecycle[1].id)
    asked = threads.asked

    _pass_minutes(lifecycle, LimitScheduler(service, lifecycle[3]), 1)

    assert threads.asked == asked


@pytest.mark.parametrize("starts_at_once", [True, False])
def test_a_check_that_saw_the_question_leaves_the_reply_with_one_reader(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
    starts_at_once: bool,
) -> None:
    _, session, execution, clock, _ = lifecycle
    execution.running = True
    service, threads = _with_failing_threads(lifecycle, stored_session[0])
    scheduler = LimitScheduler(service, clock)
    service.start(session, "hello")
    threads.failing = False
    _pass_minutes(lifecycle, scheduler, 1)
    assert _run_reader(lifecycle, ["id\n", "wait\n"]) is SessionState.WAITING_INPUT
    question = open_question(service, session.id)
    get_session, list_sessions = service.get_session, service.list_sessions

    def reply_meanwhile() -> None:
        monkeypatch.setattr(service, "get_session", get_session)
        monkeypatch.setattr(service, "list_sessions", list_sessions)
        threads.failing = not starts_at_once
        service.reply(session.id, question, "go on")
        threads.failing = False

    def get_then_reply(session_id: UUID) -> Session:
        seen = get_session(session_id)
        reply_meanwhile()
        return seen

    def list_then_reply(*, state: SessionState) -> list[Session]:
        seen = list_sessions(state=state)
        reply_meanwhile()
        return seen

    monkeypatch.setattr(service, "get_session", get_then_reply)
    monkeypatch.setattr(service, "list_sessions", list_then_reply)
    _pass_minutes(lifecycle, scheduler, 1)

    assert service.get_session(session.id).container_id == "2"
    assert _run_reader(lifecycle, ["id\n", "done\n"]) is SessionState.COMPLETED


def test_a_workflow_step_whose_reader_finishes_at_once_moves_the_run_on(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    base = lifecycle[0]
    execution = LoggingNode()
    execution.checked = False
    execution.lines = ["done"]

    def read_at_once(read: Callable[[], None]) -> None:
        read()

    base.host = replace(base.host, spawn=read_at_once)

    direct = start_direct_run(base, stored_session, execution, TWO_STEP_PIPELINE)

    assert direct.first().state is SessionState.COMPLETED
    assert direct.run.state == OrchestratorRunState.RUNNING
    direct.runner.tick()
    direct.runner.tick()
    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.COMPLETED
