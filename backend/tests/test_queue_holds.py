from datetime import datetime, timedelta
from pathlib import Path
from threading import Semaphore
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from yaml import safe_load

from demo.fakes import NOW, FakeClock, FakeExecutionNode
from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import OrchestratorRunState, Session
from nightdokk.core.orchestrator import OrchestratorSpec, parse_orchestrator_data
from support import Lifecycle
from test_orchestrator_runner import (
    PIPELINE,
    LoggingNode,
    runner_api,
    start_direct_run,
    wait_for,
)
from test_stage_loops import ONE_STEP

__all__ = ["runner_api"]

State = OrchestratorRunState
OTHER = ONE_STEP.replace("provider: codex", "provider: claude")


def parsed(pipeline: str) -> OrchestratorSpec:
    return parse_orchestrator_data(safe_load(pipeline))


class Line:
    def __init__(self, lifecycle: Lifecycle, stored: tuple[Database, Session]) -> None:
        self.database = stored[0]
        self.node = LoggingNode()
        self.node.checked = False
        self.direct = start_direct_run(lifecycle[0], stored, self.node, ONE_STEP)
        self.service = self.direct.service
        self.runner = self.direct.runner
        clock = self.service.host.clock
        assert isinstance(clock, FakeClock)
        self.clock = clock
        self.limits = LimitScheduler(self.service, clock)
        self.working = [self.direct.run.id, *(self.start() for _ in range(2))]

    def start(self, spec: OrchestratorSpec | None = None) -> UUID:
        return self.runner.start(spec or parsed(ONE_STEP), self.direct.run.project_id, None).id

    def print(self, run_id: UUID, *lines: str) -> None:
        self.node.lines = list(lines)
        self.service.consume_logs(self.direct.runs.step_sessions(run_id)[-1].id)

    def after(self, **time: float) -> None:
        self.clock.offset += timedelta(**time)
        self.limits.tick()
        self.runner.tick()

    def states(self, runs: list[UUID]) -> list[State]:
        return [self.direct.runs.get_run(run_id).state for run_id in runs]

    def holds(self) -> list[tuple[str, str | None, datetime | None]]:
        return [(hold.kind, hold.provider, hold.until) for hold in self.runner.queue_holds]


@pytest.fixture
def line(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Line:
    return Line(lifecycle, stored_session)


@pytest.mark.parametrize(
    ("problem", "kind"), [("disk_full", "disk_full"), ("image_missing", "image_missing")]
)
def test_a_problem_of_the_computer_leaves_the_queue_as_it_is_until_it_is_gone(
    line: Line, problem: str, kind: str
) -> None:
    waiting = [line.start() for _ in range(4)]
    for run_id in line.working:
        line.print(run_id, "done")
    setattr(line.node, problem, True)

    line.after(seconds=1)
    line.after(hours=9)

    assert line.states(waiting) == [State.QUEUED] * 4
    assert line.holds() == [(kind, None, None)]

    setattr(line.node, problem, False)
    line.after(seconds=1)

    assert line.states(waiting) == [State.RUNNING] * 3 + [State.QUEUED]
    assert line.holds() == []


def test_a_usage_limit_holds_the_queue_and_after_the_reset_the_paused_runs_go_first(
    line: Line,
) -> None:
    waiting = [line.start() for _ in range(4)]
    for run_id in line.working:
        line.print(run_id, "id", "quota")

    line.after(minutes=1)

    assert line.states(line.working) == [State.PAUSED_LIMIT] * 3
    assert line.states(waiting) == [State.QUEUED] * 4
    assert line.holds() == [("usage_limit", "codex", NOW + timedelta(minutes=6))]

    line.after(minutes=5)

    assert line.states(line.working) == [State.RUNNING] * 3
    assert line.states(waiting) == [State.QUEUED] * 4

    line.print(line.working[0], "done")
    line.after(seconds=1)
    assert line.states(waiting) == [State.RUNNING, *[State.QUEUED] * 3]


def test_the_queue_waits_when_it_is_asked_just_before_the_paused_runs_continue(line: Line) -> None:
    waiting = line.start()
    for run_id in line.working:
        line.print(run_id, "id", "quota")
    line.after(minutes=1)

    line.clock.offset = timedelta(minutes=6)
    line.runner.tick()
    assert line.states([waiting]) == [State.QUEUED]

    line.after(seconds=0)
    assert line.states([*line.working, waiting]) == [State.RUNNING] * 3 + [State.QUEUED]


def test_a_limit_without_a_known_reset_holds_the_queue_until_the_paused_run_continues(
    line: Line,
) -> None:
    waiting = line.start()
    line.print(line.working[0], "id", "unknown reset")

    line.after(hours=5)
    assert line.states([waiting]) == [State.QUEUED]

    for run_id in line.working[1:]:
        line.print(run_id, "done")
    line.after(minutes=1)
    assert line.states([line.working[0], waiting]) == [State.RUNNING] * 2


def test_a_paused_run_that_never_continues_does_not_hold_the_queue_for_ever(line: Line) -> None:
    waiting = line.start()
    line.print(line.working[0], "id", "quota")
    line.runner.tick()

    line.clock.offset = timedelta(minutes=15)
    line.runner.tick()
    assert line.states([waiting]) == [State.QUEUED]

    line.clock.offset = timedelta(minutes=16)
    line.runner.tick()
    assert line.states([waiting]) == [State.RUNNING]


def test_after_a_sign_in_failure_one_run_an_hour_tries_and_the_rest_waits(line: Line) -> None:
    waiting = [line.start() for _ in range(4)]
    for run_id in line.working:
        line.print(run_id, "id", "signed out")

    line.after(seconds=1)
    assert line.states(line.working) == [State.FAILED] * 3
    assert line.states(waiting) == [State.QUEUED] * 4
    assert line.holds() == [("signed_out", "codex", NOW + timedelta(hours=1))]
    line.after(minutes=59)
    assert line.states(waiting) == [State.QUEUED] * 4

    line.after(minutes=1)
    assert line.states(waiting) == [State.RUNNING, *[State.QUEUED] * 3]

    line.print(waiting[0], "id", "signed out")
    line.after(minutes=59)
    assert line.states(waiting) == [State.FAILED, *[State.QUEUED] * 3]

    line.after(minutes=2)
    assert line.states(waiting[1:]) == [State.RUNNING, *[State.QUEUED] * 2]
    line.print(waiting[1], "id", "done")
    line.after(seconds=1)
    assert line.states(waiting[1:]) == [State.COMPLETED, *[State.RUNNING] * 2]


def test_a_try_that_still_works_after_ten_minutes_opens_the_queue(line: Line) -> None:
    waiting = [line.start() for _ in range(3)]
    for run_id in line.working:
        line.print(run_id, "id", "signed out")
    line.after(hours=1, seconds=1)
    assert line.states(waiting) == [State.RUNNING, *[State.QUEUED] * 2]

    line.after(minutes=9)
    assert line.states(waiting) == [State.RUNNING, *[State.QUEUED] * 2]
    line.after(minutes=1)
    assert line.states(waiting) == [State.RUNNING] * 3


def test_a_session_that_ended_before_the_sign_in_failure_does_not_prove_a_sign_in(
    line: Line,
) -> None:
    waiting = line.start()
    line.clock.offset = timedelta(minutes=5)
    line.print(line.working[0], "done")
    line.print(line.working[1], "id", "signed out")
    line.service.archive_steps(
        [line.direct.runs.step_sessions(line.working[0])[-1].id], lambda: None
    )

    line.after(minutes=5)

    assert line.states([waiting]) == [State.QUEUED]


def test_another_provider_is_not_held_and_its_broken_run_fails_alone(line: Line) -> None:
    first = line.start()
    other = line.start(parsed(OTHER))
    line.print(line.working[0], "id", "quota")

    line.runner.tick()

    assert line.states([first, other]) == [State.QUEUED, State.FAILED]
    failure = line.direct.runs.get_run(other).failure
    assert failure is not None and "No provider is configured" in failure.model_dump_json()


def test_a_new_run_waits_too_when_the_queue_is_empty(line: Line) -> None:
    line.print(line.working[0], "id", "quota")
    line.runner.tick()

    waiting = line.start()

    assert line.states([waiting]) == [State.QUEUED]
    assert len(line.node.launched) == 3


class CountingNode(FakeExecutionNode):
    def __init__(self) -> None:
        super().__init__()
        self.disk_checks = Semaphore(0)

    def check_disk_space_bytes(self, path: Path) -> int:
        self.disk_checks.release()
        return super().check_disk_space_bytes(path)

    def let_a_round_end(self) -> None:
        while self.disk_checks.acquire(blocking=False):
            pass
        for _ in range(2):
            assert self.disk_checks.acquire(timeout=30)


@pytest.mark.parametrize("runner_api", [CountingNode], indirect=True)
def test_the_api_shows_the_reason_once_and_the_run_starts_when_it_is_gone(
    runner_api: tuple[TestClient, FakeExecutionNode, str, Database],
) -> None:
    client, execution, project_id, _ = runner_api
    assert client.get("/api/queue").json() == {"holds": []}
    execution.disk_full = True
    body = {"project_id": project_id, "yaml": PIPELINE}
    runs = [client.post("/api/orchestrators", json=body).json() for _ in range(2)]
    assert [run["state"] for run in runs] == ["queued"] * 2

    held = {"kind": "disk_full", "provider": None, "message": "disk full", "until": None}
    assert isinstance(execution, CountingNode)
    execution.let_a_round_end()
    assert client.get("/api/queue").json() == {"holds": [held]}

    execution.lines = ["done"]
    execution.disk_full = False
    for run in runs:
        wait_for(client, str(run["id"]), "waiting_input")
    assert client.get("/api/queue").json() == {"holds": []}
