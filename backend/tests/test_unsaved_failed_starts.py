import sqlite3
from collections.abc import Generator
from contextlib import contextmanager
from uuid import UUID, uuid4

import pytest
from yaml import safe_load

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.failed_starts import UnsavedFailedStartError
from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import OrchestratorRunState, Session
from nightdokk.core.orchestrator import parse_orchestrator_data
from nightdokk.core.ports import ContainerNotStoppedError, ContainerSpec
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, cancel_now, database_refuses
from test_orchestrator_runner import TWO_STEP_PIPELINE, LoggingNode, start_direct_run
from test_workflow_step_orders import cut_off_before_the_first_step


def _refuse_image(_: ContainerSpec) -> str:
    raise RuntimeError("no such image")


@contextmanager
def _starts_fail(lifecycle: Lifecycle) -> Generator[None]:
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(lifecycle[2], "start_container", _refuse_image)
        yield


def _lose_a_failed_start(lifecycle: Lifecycle) -> None:
    service, session, *_ = lifecycle
    with (
        _starts_fail(lifecycle),
        database_refuses(SessionState.FAILED),
        pytest.raises(UnsavedFailedStartError, match="no such image"),
    ):
        service.start(session, "hello")
    assert service.get_session(session.id).state is SessionState.PROVISIONING


def test_a_failed_start_is_saved_once_the_database_accepts_it(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, clock, _ = lifecycle
    _lose_a_failed_start(lifecycle)
    scheduler = LimitScheduler(service, clock)

    with database_refuses(SessionState.FAILED):
        scheduler.tick()
        scheduler.tick()
    assert service.get_session(session.id).state is SessionState.PROVISIONING

    scheduler.tick()

    failed = service.get_session(session.id)
    assert (failed.state, failed.error_message) == (SessionState.FAILED, "no such image")
    states = [event.payload_json for event in service.events_after(session.id, 0)]
    assert sum("failed" in state for state in states) == 1

    read: list[UUID] = []
    get_session = SqliteSessionRepository.get_session

    def note_read(repository: SqliteSessionRepository, session_id: UUID) -> Session:
        read.append(session_id)
        return get_session(repository, session_id)

    monkeypatch.setattr(SqliteSessionRepository, "get_session", note_read)
    scheduler.tick()
    assert read == []


def test_one_failure_that_cannot_be_saved_does_not_hold_back_another(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, first, _, clock, _ = lifecycle
    identifier = uuid4()
    second = first.validated_copy(id=identifier, branch_name=f"nightdokk/{identifier}")
    _lose_a_failed_start(lifecycle)
    _lose_a_failed_start((service, second, *lifecycle[2:]))
    update = SqliteSessionRepository.update_session

    def refuse_first(repository: SqliteSessionRepository, changed: Session) -> None:
        if changed.id == first.id:
            raise sqlite3.OperationalError("database is locked")
        update(repository, changed)

    monkeypatch.setattr(SqliteSessionRepository, "update_session", refuse_first)
    LimitScheduler(service, clock).tick()

    assert service.get_session(first.id).state is SessionState.PROVISIONING
    assert service.get_session(second.id).state is SessionState.FAILED


def test_a_start_still_under_way_is_left_alone(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    identifier = uuid4()
    lost = session.validated_copy(id=identifier, branch_name=f"nightdokk/{identifier}")
    _lose_a_failed_start((service, lost, *lifecycle[2:]))
    start = execution.start_container
    seen: list[SessionState] = []

    def tick_and_start(spec: ContainerSpec) -> str:
        LimitScheduler(service, clock).tick()
        seen.append(service.get_session(session.id).state)
        return start(spec)

    monkeypatch.setattr(execution, "start_container", tick_and_start)

    assert service.start(session, "hello").state is SessionState.RUNNING
    assert seen == [SessionState.PROVISIONING]
    assert service.get_session(lost.id).state is SessionState.FAILED


def test_a_cancelled_session_stays_cancelled(
    lifecycle: Lifecycle, caplog: pytest.LogCaptureFixture
) -> None:
    service, session, _, clock, _ = lifecycle
    _lose_a_failed_start(lifecycle)
    cancel_now(service, session.id)
    caplog.clear()

    LimitScheduler(service, clock).tick()

    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert caplog.messages == []


def _lose_a_start_with_its_container(lifecycle: Lifecycle) -> str:
    service, session, execution, _, _ = lifecycle

    def refuse_stop(_: str) -> None:
        raise RuntimeError("cannot stop")

    with (
        pytest.MonkeyPatch.context() as patch,
        database_refuses(SessionState.RUNNING, SessionState.FAILED),
        pytest.raises(UnsavedFailedStartError, match="cannot stop"),
    ):
        patch.setattr(execution, "stop_container", refuse_stop)
        service.start(session, "hello")
    (left,) = service.containers.of_session(session.id)
    assert left.running
    return left.id


def test_a_container_that_was_neither_saved_nor_stopped_does_not_stay(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, clock, _ = lifecycle
    left = _lose_a_start_with_its_container(lifecycle)

    LimitScheduler(service, clock).tick()
    ContainerCleanup(service).stop_unneeded()

    assert service.get_session(session.id).state is SessionState.FAILED
    assert execution.stopped == [left]


def test_a_failed_start_that_is_not_saved_leaves_the_session_to_its_cancel(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    _lose_a_start_with_its_container(lifecycle)
    scheduler = LimitScheduler(service, clock)
    during_the_cancel: list[SessionState] = []

    def tick_and_refuse(_: str) -> None:
        scheduler.tick()
        during_the_cancel.append(service.get_session(session.id).state)
        raise RuntimeError("cannot stop")

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", tick_and_refuse)
        with pytest.raises(ContainerNotStoppedError):
            cancel_now(service, session.id)
    assert set(during_the_cancel) == {SessionState.PROVISIONING}

    scheduler.tick()

    assert service.get_session(session.id).state is SessionState.PROVISIONING
    assert cancel_now(service, session.id).state is SessionState.CANCELLED


@pytest.mark.parametrize("cut_off_before", [False, True])
def test_a_run_waits_for_a_step_that_is_not_saved_as_failed(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], *, cut_off_before: bool
) -> None:
    execution = LoggingNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    spec = parse_orchestrator_data(safe_load(TWO_STEP_PIPELINE))
    if cut_off_before:
        cut_off_before_the_first_step(direct, stored_session[0])

    with (
        pytest.MonkeyPatch.context() as patch,
        database_refuses(SessionState.FAILED),
    ):
        patch.setattr(execution, "start_container", _refuse_image)
        if cut_off_before:
            direct.runner.tick()
        else:
            with pytest.raises(UnsavedFailedStartError, match="no such image"):
                direct.runner.start(spec, direct.run.project_id, None)
        direct.runner.tick()
    (waiting,) = [run for run in direct.runs.list_running_runs() if run.id != direct.run.id]
    (step,) = direct.runs.step_sessions(waiting.id)
    assert step.state is SessionState.PROVISIONING

    LimitScheduler(direct.service, lifecycle[3]).tick()
    direct.runner.tick()

    assert direct.service.get_session(step.id).state is SessionState.FAILED
    assert direct.runs.get_run(waiting.id).state is OrchestratorRunState.FAILED
