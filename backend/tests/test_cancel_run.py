import sqlite3
from datetime import timedelta
from threading import Event, Thread
from uuid import uuid4

import pytest

from demo.fakes import NOW, FakeConnections, FakeExecutionNode
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sessions import SqliteActionRepository
from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import (
    BranchFetchDone,
    LaunchFailedReason,
    OrchestratorRun,
    OrchestratorRunState,
    PausedLimitInfo,
    Session,
    StepFailedReason,
)
from nightdokk.core.runs import CancellingReason, NoConnectionReason, build_runs
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, after_a_restart, run_jobs
from test_orchestrator_runner import (
    TWO_STEP_PIPELINE,
    DirectRun,
    LoggingNode,
    git,
    start_direct_run,
)
from test_stage_loops import GATED


@pytest.fixture
def direct(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> DirectRun:
    execution = LoggingNode()
    execution.checked = False
    return start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)


def _lose_the_container(direct: DirectRun) -> None:
    execution = direct.service.host.execution
    assert isinstance(execution, FakeExecutionNode)
    execution.removed.append("1")
    direct.service.fail_missing_container(direct.first())


def _fail(direct: DirectRun) -> OrchestratorRun:
    _lose_the_container(direct)
    direct.runner.tick()
    failed = direct.runs.get_run(direct.run.id)
    assert failed.state is OrchestratorRunState.FAILED
    assert failed.failure is not None
    return failed


def test_a_failed_run_stays_open_until_you_cancel_it_and_keeps_its_reason(
    direct: DirectRun, lifecycle: Lifecycle
) -> None:
    failed = _fail(direct)
    for _ in range(3):
        run_jobs(direct.service)
        direct.runner.tick()
    assert direct.runs.get_run(direct.run.id) == failed
    assert (direct.first().archiving, direct.first().archived_at) == (False, None)

    cancelled = direct.runner.cancel(direct.run.id)

    assert cancelled.state is OrchestratorRunState.CANCELLED
    assert cancelled.failure == failed.failure
    assert direct.runs.get_run(direct.run.id) == cancelled
    assert direct.first().archiving
    run_jobs(direct.service)
    archived = direct.first()
    assert archived.state is SessionState.FAILED
    assert archived.archived_at is not None

    lifecycle[3].offset += timedelta(hours=1)
    assert direct.runner.cancel(direct.run.id) == cancelled
    run_jobs(direct.service)
    direct.runner.tick()
    assert direct.runs.get_run(direct.run.id) == cancelled
    assert direct.first() == archived


def _refuse(*_: object) -> None:
    raise sqlite3.OperationalError("disk full")


@pytest.mark.parametrize(
    ("repository", "write"),
    [(SqliteActionRepository, "save_closing"), (SqliteOrchestratorRepository, "update_run")],
)
def test_a_cancel_that_cannot_be_saved_leaves_the_run_failed_and_its_sessions_open(
    direct: DirectRun, monkeypatch: pytest.MonkeyPatch, repository: type, write: str
) -> None:
    failed = _fail(direct)

    with monkeypatch.context() as patch:
        patch.setattr(repository, write, _refuse)
        with pytest.raises(sqlite3.OperationalError):
            direct.runner.cancel(direct.run.id)

    assert direct.runs.get_run(direct.run.id) == failed
    assert not direct.first().archiving
    assert direct.runner.cancel(direct.run.id).state is OrchestratorRunState.CANCELLED
    assert direct.first().archiving


def test_after_a_restart_the_sessions_of_a_cancelled_run_are_still_archived(
    direct: DirectRun, stored_session: tuple[Database, Session]
) -> None:
    _fail(direct)
    direct.runner.cancel(direct.run.id)
    assert direct.first().archived_at is None

    restarted = after_a_restart(direct.service, stored_session[0])
    restarted.waiting_actions.carry_out_waiting()
    run_jobs(restarted)

    assert direct.first().archived_at is not None


def test_a_cancel_during_the_tick_that_fails_the_run_waits_for_the_tick(
    direct: DirectRun, monkeypatch: pytest.MonkeyPatch
) -> None:
    _lose_the_container(direct)
    update = SqliteOrchestratorRepository.update_run
    asked = Event()
    refused: list[ValueError] = []

    def cancel() -> None:
        asked.set()
        try:
            direct.runner.cancel(direct.run.id)
        except ValueError as exc:
            refused.append(exc)

    cancelling = Thread(target=cancel, daemon=True)

    def update_while_you_cancel(
        repository: SqliteOrchestratorRepository, run: OrchestratorRun
    ) -> None:
        if run.state is OrchestratorRunState.FAILED:
            cancelling.start()
            assert asked.wait(5)
            cancelling.join(0.3)
        update(repository, run)

    monkeypatch.setattr(SqliteOrchestratorRepository, "update_run", update_while_you_cancel)

    direct.runner.tick()
    cancelling.join(5)

    assert refused == []
    cancelled = direct.runs.get_run(direct.run.id)
    assert cancelled.state is OrchestratorRunState.CANCELLED
    assert isinstance(cancelled.failure, StepFailedReason)
    assert direct.first().archiving


def _add_run(
    direct: DirectRun, state: OrchestratorRunState, failure: LaunchFailedReason | None = None
) -> OrchestratorRun:
    run = direct.run.validated_copy(
        id=uuid4(), state=state, failure=failure, created_at=NOW, updated_at=NOW
    )
    direct.runs.create_run(run)
    return run


def test_a_failed_run_without_a_session_can_be_cancelled(direct: DirectRun) -> None:
    failure = LaunchFailedReason(step_id="implement", error="disk full")
    run = _add_run(direct, OrchestratorRunState.FAILED, failure)

    cancelled = direct.runner.cancel(run.id)

    assert (cancelled.state, cancelled.failure) == (OrchestratorRunState.CANCELLED, failure)
    assert cancelled.current_step_id is None
    assert not direct.first().archiving


def test_a_completed_run_is_not_cancelled(direct: DirectRun) -> None:
    run = _add_run(direct, OrchestratorRunState.COMPLETED)

    with pytest.raises(ValueError, match="The run is completed"):
        direct.runner.cancel(run.id)

    assert direct.runs.get_run(run.id) == run


def test_a_queued_run_that_you_cancel_never_starts(direct: DirectRun) -> None:
    run = _add_run(direct, OrchestratorRunState.QUEUED)

    direct.runner.cancel(run.id)
    direct.runner.tick()

    assert direct.runs.get_run(run.id).state is OrchestratorRunState.CANCELLED
    assert direct.runs.step_sessions(run.id) == []


def test_a_working_run_that_you_cancel_stops_its_agent_and_stays_cancelled(
    direct: DirectRun,
) -> None:
    execution = direct.service.host.execution
    assert isinstance(execution, FakeExecutionNode)
    execution.running = True
    git(execution.launched[0].workspace, "commit", "--allow-empty", "-m", "half done")

    cancelled = direct.runner.cancel(direct.run.id)
    execution.running = None
    run_jobs(direct.service)
    direct.branches.tick()
    direct.runner.tick()

    assert (cancelled.state, cancelled.failure) == (OrchestratorRunState.CANCELLED, None)
    assert direct.runs.get_run(direct.run.id) == cancelled
    stopped = direct.first()
    assert stopped.state is SessionState.CANCELLED
    assert stopped.archived_at is not None
    assert "1" in execution.stopped
    assert isinstance(stopped.branch_fetch, BranchFetchDone)
    assert len(direct.runs.step_sessions(direct.run.id)) == 1


def test_a_run_that_waits_for_your_approval_can_be_cancelled_and_not_approved_after(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED)
    direct.finish_first(execution)
    direct.runner.tick()
    assert direct.runs.get_run(direct.run.id).state is OrchestratorRunState.WAITING_INPUT

    cancelled = direct.runner.cancel(direct.run.id)

    with pytest.raises(ValueError, match="approv"):
        direct.runner.approve(direct.run.id, direct.first().id)
    run_jobs(direct.service)
    direct.runner.tick()
    assert direct.runs.get_run(direct.run.id) == cancelled
    assert direct.first().state is SessionState.COMPLETED
    assert direct.first().archived_at is not None


@pytest.mark.parametrize("state", [SessionState.WAITING_INPUT, SessionState.PAUSED_LIMIT])
def test_a_cancelled_run_that_waited_is_being_stopped_until_its_session_is_archived(
    direct: DirectRun, stored_session: tuple[Database, Session], state: SessionState
) -> None:
    paused = PausedLimitInfo(resume_at=NOW) if state is SessionState.PAUSED_LIMIT else None
    waiting = direct.first().validated_copy(state=state, paused_limit=paused)
    direct.service.executor.sessions.update_session(waiting)

    direct.runner.cancel(direct.run.id)

    records = SqliteRunRepository(stored_session[0])
    (run,) = build_runs(records.get_run_records(direct.run.id))
    assert (run.state, run.reason) == (SessionState.CANCELLED, CancellingReason())
    run_jobs(direct.service)
    (run,) = build_runs(records.get_run_records(direct.run.id))
    assert (run.state, run.reason) == (SessionState.CANCELLED, None)


@pytest.mark.parametrize("steady", [True, False])
def test_a_cancelled_run_that_waited_for_its_connection_never_continues(
    direct: DirectRun,
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    steady: bool,
) -> None:
    execution, connections = direct.service.host.execution, direct.service.host.connections
    assert isinstance(execution, FakeExecutionNode) and isinstance(connections, FakeConnections)
    execution.lines = ["id\n", "lost\n"]
    connections.down = True
    direct.service.consume_logs(direct.first().id)
    direct.runner.tick()
    records = SqliteRunRepository(stored_session[0])
    (run,) = build_runs(records.get_run_records(direct.run.id))
    assert run.reason == NoConnectionReason()

    cancelled = direct.runner.cancel(direct.run.id)
    connections.down, connections.steady = False, steady
    lifecycle[3].offset += timedelta(hours=1)
    LimitScheduler(direct.service, lifecycle[3]).tick()
    run_jobs(direct.service)
    LimitScheduler(direct.service, lifecycle[3]).tick()
    direct.runner.tick()

    (run,) = build_runs(records.get_run_records(direct.run.id))
    assert (run.state, run.reason) == (SessionState.CANCELLED, None)
    assert direct.runs.get_run(direct.run.id) == cancelled
    assert direct.first().archived_at is not None
    assert len(execution.launched) == 1
