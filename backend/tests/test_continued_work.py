import sqlite3
from collections.abc import Callable
from uuid import UUID

import pytest

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.containers import SessionContainers
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.core.models import OrchestratorRunState, Session
from nightdokk.core.ports import ContainerSpec
from nightdokk.core.run_returns import RunReturn
from nightdokk.core.state_machine import InvalidTransitionError, SessionState
from support import Lifecycle, run_jobs, session_like
from test_orchestrator_runner import DirectRun, LoggingNode, git, start_direct_run

type Loop = tuple[DirectRun, LoggingNode, Database]


@pytest.fixture
def red(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Loop:
    execution, database = LoggingNode(), stored_session[0]
    execution.log = "FAILED test_a"
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    git(execution.launched[0].workspace, "commit", "--allow-empty", "-m", "broken")
    _finish_round((direct, execution, database), passed=False)
    return direct, execution, database


def _say(loop: Loop, *lines: str) -> None:
    direct, execution, _ = loop
    execution.lines = list(lines)
    direct.service.consume_logs(_sessions(direct)[-1].id)


def _finish_round(loop: Loop, *, passed: bool) -> None:
    direct, _, database = loop
    _say(loop, "id", "done")
    direct.runner.tick()
    with database.write() as conn:
        conn.execute("UPDATE run_commits SET checks_passed = ?", (int(passed),))


def _sessions(direct: DirectRun) -> list[Session]:
    return direct.runs.step_sessions(direct.run.id)


def _state(direct: DirectRun) -> OrchestratorRunState:
    return direct.runs.get_run(direct.run.id).state


def _working(execution: LoggingNode) -> list[str]:
    return [found.id for found in execution.list_managed_containers() if found.running]


def _returns(direct: DirectRun) -> list[tuple[int, UUID]]:
    return [(each.number, each.session_id) for each in direct.runs.list_returns(direct.run.id)]


def test_the_same_agent_continues_with_the_reason_alone(red: Loop) -> None:
    direct, execution, _ = red
    before = direct.first()

    direct.runner.tick()

    (session,) = _sessions(direct)
    command = execution.launched[1].command
    assert command[:3] == ("provider", "--resume", "provider-id")
    assert "FAILED test_a" in command[3]
    assert "Implement it." not in command[3]
    assert execution.launched[1].workspace == execution.launched[0].workspace
    assert (session.id, session.state) == (before.id, SessionState.RUNNING)
    assert (session.branch_fetch, session.finished_at) == (None, None)
    assert _returns(direct) == [(1, session.id)]

    git(execution.launched[1].workspace, "commit", "--allow-empty", "-m", "fixed")
    _finish_round(red, passed=True)
    direct.runner.tick()

    assert _state(direct) == OrchestratorRunState.COMPLETED
    assert len(execution.launched) == 2


def test_one_agent_works_seven_rounds_and_then_the_run_fails(red: Loop) -> None:
    direct, execution, _ = red
    for _ in range(6):
        direct.runner.tick()
        assert _state(direct) == OrchestratorRunState.RUNNING
        _finish_round(red, passed=False)
    direct.runner.tick()

    assert _state(direct) == OrchestratorRunState.FAILED
    assert (len(_sessions(direct)), len(execution.launched)) == (1, 7)
    assert [number for number, _ in _returns(direct)] == [1, 2, 3, 4, 5, 6]


def _stays_running(_: SessionContainers, _session: UUID, _container: str) -> None:
    pass


def _cut_off_after[**P, R](act: Callable[P, R]) -> Callable[P, R]:
    def cut_off(*args: P.args, **kwargs: P.kwargs) -> R:
        act(*args, **kwargs)
        raise sqlite3.OperationalError("cut off")

    return cut_off


@pytest.mark.parametrize("stops", [True, False], ids=["stopped", "left running"])
@pytest.mark.parametrize("moment", ["stop", "start", "count", "session", "run"])
def test_a_move_cut_off_at_any_point_is_counted_once_and_leaves_one_agent(
    red: Loop, moment: str, stops: bool
) -> None:
    direct, execution, _ = red
    owner, name = {
        "stop": (SessionContainers, "stop_all"),
        "start": (type(execution), "start_container"),
        "count": (SqliteOrchestratorRepository, "add_return"),
        "session": (SqliteSessionRepository, "update_session"),
        "run": (SqliteOrchestratorRepository, "update_run"),
    }[moment]
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(owner, name, _cut_off_after(getattr(owner, name)))
        if not stops:
            patch.setattr(SessionContainers, "stop", _stays_running)
        direct.runner.tick()
    for _ in range(3):
        ContainerCleanup(direct.service).stop_unneeded()
        direct.runner.tick()

    (session,) = _sessions(direct)
    assert session.state == SessionState.RUNNING
    assert _returns(direct) == [(1, session.id)]
    assert _working(execution) == [session.container_id]


def test_a_restart_stops_the_container_that_was_not_saved_and_sends_the_work_back(
    red: Loop,
) -> None:
    direct, execution, _ = red
    with pytest.MonkeyPatch.context() as patch:
        cut_off = _cut_off_after(LoggingNode.start_container)
        patch.setattr(LoggingNode, "start_container", cut_off)
        direct.runner.tick()
    assert _working(execution) == ["2"]

    StartupReconciler(direct.service, execution).reconcile()

    assert _working(execution) == []
    direct.runner.tick()
    assert _working(execution) == ["3"]
    assert len(_returns(direct)) == 1


@pytest.mark.parametrize("cancels", [False, True], ids=["next round", "cancel"])
def test_a_leftover_that_outlives_a_restart_never_works_beside_another_agent(
    red: Loop, cancels: bool
) -> None:
    direct, execution, _ = red

    def refuses(_self: LoggingNode, _container: str) -> None:
        raise RuntimeError("It does not stop")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(LoggingNode, "stop_container", refuses)
        with pytest.MonkeyPatch.context() as crash:
            crash.setattr(
                LoggingNode, "start_container", _cut_off_after(LoggingNode.start_container)
            )
            crash.setattr(SessionContainers, "stop", _stays_running)
            direct.runner.tick()
        StartupReconciler(direct.service, execution).reconcile()
        assert _working(execution) == ["2"]

        if cancels:
            direct.runner.cancel(direct.run.id)
            run_jobs(direct.service)
        direct.runner.tick()

        assert _working(execution) == ["2"]
        assert _returns(direct) == []
        over = OrchestratorRunState.CANCELLED if cancels else OrchestratorRunState.RUNNING
        assert _state(direct) == over

    direct.service.waiting_actions.carry_out_waiting()
    run_jobs(direct.service)
    StartupReconciler(direct.service, execution).reconcile()

    assert _working(execution) == []
    direct.runner.tick()
    assert _working(execution) == ([] if cancels else ["3"])


def test_a_run_waits_for_a_new_container_that_was_not_saved_and_does_not_stop(red: Loop) -> None:
    direct, execution, _ = red

    def refuses(_self: LoggingNode, _container: str) -> None:
        raise RuntimeError("It does not stop")

    with pytest.MonkeyPatch.context() as patch:
        cut_off = _cut_off_after(SqliteOrchestratorRepository.add_return)
        patch.setattr(SqliteOrchestratorRepository, "add_return", cut_off)
        patch.setattr(LoggingNode, "stop_container", refuses)
        direct.runner.tick()

    assert _working(execution) == ["2"]
    assert (_state(direct), _returns(direct)) == (OrchestratorRunState.RUNNING, [])


def test_a_return_waits_for_podman_and_then_goes_on(red: Loop) -> None:
    direct, execution, _ = red

    def breaks(_self: LoggingNode, _spec: ContainerSpec) -> str:
        execution.available = False
        raise RuntimeError("Cannot connect to Podman")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(LoggingNode, "start_container", breaks)
        direct.runner.tick()
    assert (_state(direct), _returns(direct)) == (OrchestratorRunState.RUNNING, [])

    execution.available = True
    direct.runner.tick()

    assert len(_returns(direct)) == 1
    assert _sessions(direct)[0].state == SessionState.RUNNING


def test_a_return_that_cannot_start_fails_the_run_with_its_reason(red: Loop) -> None:
    direct, execution, _ = red
    execution.disk_full = True

    direct.runner.tick()

    run = direct.runs.get_run(direct.run.id)
    assert run.state == OrchestratorRunState.FAILED
    assert run.failure is not None
    assert run.failure.kind == "launch_failed"
    assert _returns(direct) == []


def test_a_new_agent_takes_over_a_lost_conversation_once_and_counts_no_round(red: Loop) -> None:
    direct, execution, _ = red
    direct.runner.tick()
    _say(red, "forgotten")

    direct.runner.tick()

    first, second = _sessions(direct)
    command = execution.launched[2].command
    assert command[0] == "provider"
    assert "--resume" not in command
    assert command[-1].startswith("Implement it.")
    assert "its commits are on the current branch" in command[-1]
    assert "FAILED test_a" in command[-1]
    assert execution.launched[2].workspace == execution.launched[0].workspace
    assert (first.state, second.state) == (SessionState.FAILED, SessionState.RUNNING)
    assert _returns(direct) == [(1, first.id)]

    _say(red, "forgotten")
    direct.runner.tick()

    assert _state(direct) == OrchestratorRunState.FAILED
    assert len(_sessions(direct)) == 2


def test_a_new_agent_that_took_a_return_over_is_not_replaced(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution, database = LoggingNode(), stored_session[0]
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    silent = direct, execution, database
    git(execution.launched[0].workspace, "commit", "--allow-empty", "-m", "broken")
    _say(silent, "done")
    direct.runner.tick()
    with database.write() as conn:
        conn.execute("UPDATE run_commits SET checks_passed = 0")
    direct.runner.tick()
    assert _returns(direct) == [(1, _sessions(direct)[1].id)]

    _say(silent, "id", "forgotten")
    direct.runner.tick()

    assert _state(direct) == OrchestratorRunState.FAILED
    assert len(_sessions(direct)) == 2


def test_a_new_agent_also_reads_why_the_work_came_back_before(red: Loop) -> None:
    direct, execution, _ = red
    direct.runner.tick()
    _finish_round(red, passed=False)
    direct.runner.tick()
    _say(red, "forgotten")

    direct.runner.tick()

    prompt = execution.launched[-1].command[-1]
    assert prompt.count("- the automatic checks of commit") == 1
    assert len(_returns(direct)) == 2


def test_a_late_fetch_leaves_an_agent_that_works_again_alone(red: Loop) -> None:
    direct, execution, _ = red
    session = direct.first()
    direct.runner.tick()
    stopped = list(execution.stopped)

    assert direct.branches.fetch_once(session.id) is None

    assert execution.stopped == stopped
    assert direct.first().state == SessionState.RUNNING


def test_a_cancelled_run_sends_nothing_back(red: Loop) -> None:
    direct, execution, _ = red

    direct.runner.cancel(direct.run.id)
    direct.runner.tick()

    assert len(execution.launched) == 1
    assert _returns(direct) == []


def test_a_session_of_no_run_stays_finished(stored_session: tuple[Database, Session]) -> None:
    finished = session_like(stored_session[1], state=SessionState.COMPLETED)
    with pytest.raises(InvalidTransitionError):
        finished.validated_copy(state=SessionState.RUNNING)


def test_a_return_is_saved_only_with_its_session(red: Loop) -> None:
    direct, _, _ = red

    def refuses(_: SqliteOrchestratorRepository, _returned: RunReturn) -> None:
        raise sqlite3.OperationalError("disk I/O error")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(SqliteOrchestratorRepository, "add_return", refuses)
        direct.runner.tick()

    assert direct.first().state == SessionState.COMPLETED
    assert _returns(direct) == []
