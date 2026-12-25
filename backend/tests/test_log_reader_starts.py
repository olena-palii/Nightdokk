from collections.abc import Callable
from dataclasses import replace
from datetime import timedelta

import pytest

from demo.fakes import FakeProvider
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.state_machine import SessionState
from support import (
    CancelDuringLaunch,
    Lifecycle,
    log_readers,
    open_question,
    session_repositories,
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


def test_a_restart_starts_one_reader_for_a_container_that_still_runs(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    log_readers(service).clear()
    execution.running = True

    StartupReconciler(service, execution).reconcile()

    assert _run_reader(lifecycle, ["id\n", "done\n"]) is SessionState.COMPLETED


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


def test_the_reader_of_a_session_cancelled_during_its_launch_reads_nothing(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    cancel = CancelDuringLaunch(service, execution, monkeypatch)
    service.start(session, "hello")
    cancel.thread.join(5)
    opened: list[str] = []
    monkeypatch.setattr(execution, "stream_logs", opened.append)

    assert _run_reader(lifecycle, []) is SessionState.CANCELLED
    assert opened == []


def test_a_reader_that_cannot_start_is_started_again_until_it_does(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    base, session, execution, clock, _ = lifecycle
    execution.running = True
    failures = [RuntimeError("can't start new thread")] * 2

    def fail_twice(read: Callable[[], None]) -> None:
        if failures:
            raise failures.pop()
        base.host.spawn(read)

    service = SessionService(
        repositories=session_repositories(stored_session[0]),
        host=replace(base.host, spawn=fail_twice),
        providers={"codex": FakeProvider()},
        image="test-image",
    )
    scheduler = LimitScheduler(service, clock)

    service.start(session, "hello")
    scheduler.tick()
    assert log_readers(base) == []
    scheduler.tick()
    scheduler.tick()

    assert execution.stopped == []
    assert _run_reader(lifecycle, ["id\n", "done\n"]) is SessionState.COMPLETED


def test_a_workflow_step_has_its_reader_even_when_the_run_cannot_be_saved(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service = lifecycle[0]
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(service, stored_session, execution, TWO_STEP_PIPELINE)
    assert len(log_readers(service)) == 1
    direct.finish_first(execution)
    log_readers(service).clear()
    update = SqliteOrchestratorRepository.update_run

    def lose_once(runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
        monkeypatch.setattr(SqliteOrchestratorRepository, "update_run", update)
        raise OSError(f"disk full: {run.id}")

    monkeypatch.setattr(SqliteOrchestratorRepository, "update_run", lose_once)
    with pytest.raises(OSError, match="disk full"):
        direct.runner.tick()

    second = direct.runs.step_sessions(direct.run.id)[1]
    assert second.state is SessionState.RUNNING
    (read,) = log_readers(service)
    execution.lines = ["done"]
    read()
    direct.runner.tick()
    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.COMPLETED


def test_a_step_that_ends_before_its_run_is_saved_moves_the_run_on(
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
