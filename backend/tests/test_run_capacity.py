from datetime import timedelta
from uuid import UUID

import pytest
from yaml import safe_load

from demo.fakes import FakeClock, FakeExecutionNode
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.runs import RunService
from nightdokk.core.models import (
    CancellingReason,
    NodeUnavailableReason,
    OrchestratorRunState,
    Session,
)
from nightdokk.core.orchestrator import OrchestratorSpec, parse_orchestrator_data
from nightdokk.core.ports import ContainerSpec
from nightdokk.core.run_capacity import MAX_WORKING_RUNS
from nightdokk.core.run_query import RunQuery
from nightdokk.core.runs import build_runs
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState
from support import Lifecycle
from test_orchestrator_runner import DirectRun, LoggingNode, git, start_direct_run
from test_stage_loops import GATED, ONE_STEP

State = OrchestratorRunState


class FailingOnceNode(LoggingNode):
    fail_next_start = False

    def start_container(self, spec: ContainerSpec) -> str:
        if self.fail_next_start:
            self.fail_next_start = False
            raise RuntimeError("no such mount")
        return super().start_container(spec)


def _spec(pipeline: str) -> OrchestratorSpec:
    return parse_orchestrator_data(safe_load(pipeline))


def _state(direct: DirectRun, run_id: UUID) -> State:
    return direct.runs.get_run(run_id).state


def _sessions(direct: DirectRun, run_id: UUID) -> list[Session]:
    return direct.runs.step_sessions(run_id)


def _finish(direct: DirectRun, execution: FakeExecutionNode, run_id: UUID) -> None:
    execution.lines = ["done"]
    direct.service.consume_logs(_sessions(direct, run_id)[-1].id)


def _fill(direct: DirectRun, pipeline: str = ONE_STEP, first: UUID | None = None) -> list[UUID]:
    others = [
        direct.runner.start(_spec(pipeline), direct.run.project_id, None).id
        for _ in range(MAX_WORKING_RUNS - 1)
    ]
    return [direct.run.id if first is None else first, *others]


def _queue(direct: DirectRun, count: int = 1, pipeline: str = ONE_STEP) -> list[UUID]:
    return [
        direct.runner.start(_spec(pipeline), direct.run.project_id, None).id for _ in range(count)
    ]


def _set_run(database: Database, run_id: UUID, state: str) -> None:
    with database.write() as conn:
        conn.execute("UPDATE orchestrator_runs SET state = ? WHERE id = ?", (state, str(run_id)))


@pytest.fixture
def started(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> tuple[DirectRun, LoggingNode, Database]:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, ONE_STEP)
    return direct, execution, stored_session[0]


def test_runs_over_the_limit_wait_queued_and_start_in_the_order_they_were_created(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, _ = started
    working = _fill(direct)
    first_waiting, second_waiting = _queue(direct, 2)

    assert [_state(direct, run_id) for run_id in working] == [State.RUNNING] * MAX_WORKING_RUNS
    assert _state(direct, first_waiting) == State.QUEUED
    assert _state(direct, second_waiting) == State.QUEUED
    assert _sessions(direct, first_waiting) == []
    assert len(execution.launched) == MAX_WORKING_RUNS

    direct.runner.tick()
    assert len(execution.launched) == MAX_WORKING_RUNS

    _finish(direct, execution, working[1])
    direct.runner.tick()

    assert _state(direct, working[1]) == State.COMPLETED
    assert _state(direct, first_waiting) == State.RUNNING
    assert _state(direct, second_waiting) == State.QUEUED
    assert len(execution.launched) == MAX_WORKING_RUNS + 1

    direct.runner.tick()
    assert _state(direct, second_waiting) == State.QUEUED


def test_a_run_that_waits_for_the_user_gives_its_place_to_the_queue(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED)
    _fill(direct)
    (waiting,) = _queue(direct)

    _finish(direct, execution, direct.run.id)
    direct.runner.tick()

    assert _state(direct, direct.run.id) == State.WAITING_INPUT
    assert _state(direct, waiting) == State.RUNNING


def test_a_run_that_waits_for_its_checks_keeps_its_place(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, _ = started
    execution.checked = True
    _fill(direct)
    (waiting,) = _queue(direct)
    git(execution.launched[0].workspace, "commit", "--allow-empty", "-m", "done")

    _finish(direct, execution, direct.run.id)
    direct.runner.tick()
    direct.runner.tick()

    assert _state(direct, direct.run.id) == State.RUNNING
    assert _sessions(direct, direct.run.id)[-1].state in TERMINAL_STATES
    assert _state(direct, waiting) == State.QUEUED


def test_a_step_sent_back_to_work_keeps_its_place_and_the_queue_neither_jumps_nor_stalls(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    execution.checked = True
    _fill(direct)
    (waiting,) = _queue(direct)
    workspace = execution.launched[0].workspace
    git(workspace, "commit", "--allow-empty", "-m", "broken")
    broken = git(workspace, "rev-parse", "HEAD")
    _finish(direct, execution, direct.run.id)
    direct.runner.tick()
    with database.write() as conn:
        conn.execute("UPDATE run_commits SET checks_passed = 0 WHERE commit_sha = ?", (broken,))

    direct.runner.tick()

    assert len(_sessions(direct, direct.run.id)) == 2
    assert _state(direct, direct.run.id) == State.RUNNING
    assert _state(direct, waiting) == State.QUEUED

    git(execution.launched[-1].workspace, "commit", "--allow-empty", "-m", "fixed")
    fixed = git(execution.launched[-1].workspace, "rev-parse", "HEAD")
    _finish(direct, execution, direct.run.id)
    direct.runner.tick()
    with database.write() as conn:
        conn.execute("UPDATE run_commits SET checks_passed = 1 WHERE commit_sha = ?", (fixed,))
    direct.runner.tick()

    assert _state(direct, direct.run.id) == State.COMPLETED
    assert _state(direct, waiting) == State.RUNNING


def test_a_queued_run_that_fails_to_launch_does_not_block_the_next_one(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FailingOnceNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, ONE_STEP)
    _fill(direct)
    unlucky, healthy = _queue(direct, 2)
    _finish(direct, execution, direct.run.id)
    execution.fail_next_start = True

    direct.runner.tick()

    assert _state(direct, unlucky) == State.FAILED
    assert _state(direct, healthy) == State.RUNNING


def test_runs_that_wait_for_an_answer_of_their_agent_do_not_stall_a_fourth(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, _ = started
    asking = _fill(direct)
    execution.lines = ["wait"]
    for run_id in asking:
        direct.service.consume_logs(_sessions(direct, run_id)[-1].id)

    (fourth,) = _queue(direct)

    assert [_state(direct, run_id) for run_id in asking] == [State.RUNNING] * MAX_WORKING_RUNS
    assert _state(direct, fourth) == State.RUNNING


def test_a_queued_run_that_already_has_its_step_is_counted_once_and_not_launched_again(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    working = _fill(direct)
    interrupted, behind = _queue(direct, 2)
    _finish(direct, execution, working[0])
    direct.runner.tick()
    assert _state(direct, interrupted) == State.RUNNING
    launched = len(execution.launched)
    _set_run(database, interrupted, "queued")

    direct.runner.tick()

    assert _state(direct, interrupted) == State.RUNNING
    assert len(_sessions(direct, interrupted)) == 1
    assert _state(direct, behind) == State.QUEUED
    assert len(execution.launched) == launched


def test_a_queued_run_that_cannot_be_started_fails_with_its_reason_and_the_line_goes_on(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    working = _fill(direct)
    (broken,) = _queue(direct, pipeline=GATED)
    (healthy,) = _queue(direct)
    snapshot = direct.runs.get_run(broken).snapshot_id
    with database.write() as conn:
        conn.execute(
            "UPDATE config_snapshots SET payload_json = '{}' WHERE id = ?", (str(snapshot),)
        )
    _finish(direct, execution, working[0])

    direct.runner.tick()
    direct.runner.tick()

    run = direct.runs.get_run(broken)
    assert run.state == State.FAILED
    assert run.failure is not None and run.failure.kind == "launch_failed"
    assert _state(direct, healthy) == State.RUNNING


def test_runs_whose_profile_cannot_be_read_give_their_places_to_the_queue(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    working = _fill(direct)
    (healthy,) = _queue(direct, pipeline=GATED)
    for run_id in working:
        _finish(direct, execution, run_id)
    with database.write() as conn:
        conn.execute(
            "UPDATE config_snapshots SET payload_json = '{}' WHERE id = ?",
            (str(direct.run.snapshot_id),),
        )

    direct.runner.tick()

    assert [_state(direct, run_id) for run_id in working] == [State.FAILED] * MAX_WORKING_RUNS
    assert _state(direct, healthy) == State.RUNNING


def test_podman_going_down_pauses_the_runs_and_holds_the_queue(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    working = _fill(direct)
    (waiting,) = _queue(direct)
    session = _sessions(direct, working[0])[-1]
    execution.lines = ["id"]
    execution.interrupt = True
    with pytest.raises(ConnectionError):
        direct.service.consume_logs(session.id)
    execution.available = False
    direct.service.hold_for_problem(
        direct.service.get_session(session.id), RuntimeError("connection lost")
    )

    direct.runner.tick()

    assert _state(direct, working[0]) == State.RUNNING
    assert _state(direct, waiting) == State.QUEUED
    (run,) = build_runs(SqliteRunRepository(database).get_run_records(working[0]))
    assert run.reason == NodeUnavailableReason()

    execution.available = True
    direct.service.executor.carry_out(session.id)
    direct.runner.tick()
    assert _state(direct, working[0]) == State.PAUSED_LIMIT
    assert _state(direct, waiting) == State.RUNNING


def test_a_run_resumed_from_a_usage_limit_above_the_limit_holds_the_queue_until_the_count_drops(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    working = _fill(direct)
    execution.lines = ["id", "quota"]
    direct.service.consume_logs(_sessions(direct, working[0])[-1].id)
    direct.runner.tick()
    assert _state(direct, working[0]) == State.PAUSED_LIMIT
    clock = direct.service.host.clock
    assert isinstance(clock, FakeClock)
    clock.offset = timedelta(minutes=20)
    later = (clock.now() + timedelta(minutes=5)).isoformat()
    with database.write() as conn:
        conn.execute(
            "UPDATE sessions SET resume_at = ? WHERE id = ?",
            (later, str(_sessions(direct, working[0])[-1].id)),
        )
    (replacement,) = _queue(direct)
    direct.runner.tick()
    assert _state(direct, replacement) == State.RUNNING

    with database.write() as conn:
        conn.execute(
            "UPDATE sessions SET state = 'running', resume_at = NULL WHERE id = ?",
            (str(_sessions(direct, working[0])[-1].id),),
        )
    direct.runner.tick()
    assert _state(direct, working[0]) == State.RUNNING
    (waiting,) = _queue(direct)

    _finish(direct, execution, working[1])
    direct.runner.tick()
    assert _state(direct, waiting) == State.QUEUED

    _finish(direct, execution, working[2])
    direct.runner.tick()
    assert _state(direct, waiting) == State.RUNNING


def test_every_unfinished_run_says_that_podman_is_down_until_it_answers(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    _fill(direct)
    _queue(direct)
    _finish(direct, execution, direct.run.id)
    direct.runner.tick()
    watch = NodeWatch(execution)
    service = RunService(
        SqliteRunRepository(database),
        SqliteSessionRepository(database),
        SqliteTokenUsageRepository(database),
        watch,
    )
    before = service.list_runs(RunQuery(50, kind="workflow"))

    execution.available = False
    watch.check()

    for run in service.list_runs(RunQuery(50, kind="workflow")):
        finished = run.state in TERMINAL_STATES
        assert (run.reason == NodeUnavailableReason()) is not finished
    execution.available = True
    watch.check()
    assert service.list_runs(RunQuery(50, kind="workflow")) == before


def test_a_run_says_that_its_step_is_being_cancelled_until_it_is(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    service = RunService(
        SqliteRunRepository(database),
        SqliteSessionRepository(database),
        SqliteTokenUsageRepository(database),
        NodeWatch(execution),
    )
    step = direct.first().id
    assert service.get_run(direct.run.id).reason is None

    direct.service.cancel(step)
    direct.runner.tick()
    shown = service.get_run(direct.run.id)
    assert (shown.state, shown.reason) == (SessionState.RUNNING, CancellingReason())

    direct.service.executor.carry_out(step)
    direct.runner.tick()
    ended = service.get_run(direct.run.id)
    assert ended.state in TERMINAL_STATES
    assert ended.reason != CancellingReason()


@pytest.mark.parametrize("unanswered", range(1, 7))
def test_no_queued_run_overtakes_an_older_one_when_podman_misses_one_check(
    started: tuple[DirectRun, LoggingNode, Database],
    monkeypatch: pytest.MonkeyPatch,
    unanswered: int,
) -> None:
    direct, execution, _ = started
    working = _fill(direct)
    older, newer = _queue(direct, 2)
    for run_id in working[:2]:
        _finish(direct, execution, run_id)
    checks = iter(range(1, 100))

    with monkeypatch.context() as patch:
        patch.setattr(execution, "is_available", lambda: next(checks) != unanswered)
        direct.runner.tick()

    if _state(direct, newer) == State.RUNNING:
        assert _state(direct, older) == State.RUNNING
    direct.runner.tick()
    assert [_state(direct, run_id) for run_id in (older, newer)] == [State.RUNNING] * 2
