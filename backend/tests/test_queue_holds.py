from datetime import datetime, timedelta
from pathlib import Path
from threading import Semaphore
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from demo.fakes import NOW, FakeClock, FakeExecutionNode
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository
from nightdokk.app.limits import LimitScheduler
from nightdokk.core.models import DiskFullError, LimitWindow, OrchestratorRunState, Session
from nightdokk.core.run_profile import RunProfile
from support import Lifecycle
from test_orchestrator_runner import (
    WORK,
    LoggingNode,
    runner_api,
    start_direct_run,
    wait_for,
)

__all__ = ["runner_api"]

State = OrchestratorRunState
OTHER = WORK.validated_copy(provider="claude")


class Line:
    def __init__(self, lifecycle: Lifecycle, stored: tuple[Database, Session]) -> None:
        self.database = stored[0]
        self.node = LoggingNode()
        self.node.checked = False
        self.direct = start_direct_run(lifecycle[0], stored, self.node)
        self.service = self.direct.service
        self.runner = self.direct.runner
        clock = self.service.host.clock
        assert isinstance(clock, FakeClock)
        self.clock = clock
        self.limits = LimitScheduler(self.service, clock)
        self.working = [self.direct.run.id, *(self.start() for _ in range(2))]

    def start(self, profile: RunProfile = WORK) -> UUID:
        return self.runner.start(profile, self.direct.run.project_id).id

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


def test_a_limit_without_a_known_reset_holds_the_queue_until_the_paused_run_continues(
    line: Line,
) -> None:
    waiting = line.start()
    line.print(line.working[0], "id", "unknown reset")

    line.after(minutes=59)
    assert line.states([waiting]) == [State.QUEUED]

    for run_id in line.working[1:]:
        line.print(run_id, "done")
    line.after(minutes=1)
    assert line.states([line.working[0], waiting]) == [State.RUNNING, State.QUEUED]
    line.after(minutes=1)
    assert line.states([line.working[0], waiting]) == [State.RUNNING] * 2


def test_another_provider_is_not_held_and_its_broken_run_fails_alone(line: Line) -> None:
    first = line.start()
    other = line.start(OTHER)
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


def test_only_a_pass_over_the_queue_changes_the_shown_reasons(line: Line) -> None:
    for run_id in line.working:
        line.print(run_id, "done")
    line.runner.tick()
    line.node.disk_full = True

    waiting = [line.start()]
    assert line.states(waiting) == [State.QUEUED]
    assert line.holds() == []
    line.runner.tick()
    assert line.holds() == [("disk_full", None, None)]

    line.node.disk_full = False
    waiting.append(line.start())
    assert line.holds() == [("disk_full", None, None)]
    line.runner.tick()
    assert line.holds() == []
    assert line.states(waiting) == [State.RUNNING] * 2


def test_a_queued_run_waits_when_the_time_of_a_paused_run_comes_during_a_round(line: Line) -> None:
    waiting = line.start()
    for run_id in line.working:
        line.print(run_id, "id", "quota")
    line.runner.tick()
    line.clock.offset = timedelta(minutes=5, seconds=59)
    line.limits.tick()
    line.clock.offset = timedelta(minutes=6)
    line.runner.tick()

    assert line.states([waiting]) == [State.QUEUED]
    assert line.holds() == [("usage_limit", "codex", None)]

    line.after(seconds=1)
    assert line.states([*line.working, waiting]) == [State.RUNNING] * 3 + [State.QUEUED]


def test_the_runs_of_a_provider_keep_their_order_when_its_limit_ends_during_a_pass(
    line: Line, monkeypatch: pytest.MonkeyPatch
) -> None:
    older, newer = line.start(), line.start()
    use_up(line, "codex", hours=1)
    line.print(line.working[0], "done")
    line.clock.offset = timedelta(hours=1, seconds=59)
    check = line.node.check_disk_space_bytes

    def check_while_time_passes(path: Path) -> int:
        line.clock.offset += timedelta(seconds=1)
        return check(path)

    monkeypatch.setattr(line.node, "check_disk_space_bytes", check_while_time_passes)
    line.runner.tick()
    assert line.states([older, newer]) == [State.QUEUED] * 2

    line.runner.tick()
    assert line.states([older, newer]) == [State.RUNNING, State.QUEUED]


def test_a_paused_run_that_fails_to_continue_lets_the_queue_go_on(
    line: Line, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(*_: object, **__: object) -> None:
        raise RuntimeError("Podman refused")

    waiting = line.start()
    line.print(line.working[0], "id", "quota")
    line.runner.tick()
    line.clock.offset = timedelta(minutes=6)
    with monkeypatch.context() as broken:
        broken.setattr(line.node, "start_container", refuse)
        line.limits.tick()

    line.runner.tick()

    assert line.states([line.working[0], waiting]) == [State.PAUSED_LIMIT, State.RUNNING]


@pytest.mark.parametrize("resumed", [False, True])
def test_a_new_run_does_not_overtake_a_paused_run_between_two_rounds(
    line: Line, resumed: bool
) -> None:
    for run_id in line.working:
        line.print(run_id, "id", "quota")
    line.runner.tick()
    line.clock.offset = timedelta(minutes=6)
    if resumed:
        line.limits.tick()

    waiting = line.start()
    assert line.states([waiting]) == [State.QUEUED]

    line.after(seconds=0)
    assert line.states([*line.working, waiting]) == [State.RUNNING] * 3 + [State.QUEUED]


def test_an_unknown_reset_lets_no_new_run_start_while_the_hourly_tries_hit_the_limit(
    line: Line,
) -> None:
    for run_id in line.working:
        line.print(run_id, "id", "unknown reset")
    line.runner.tick()
    waiting = line.start()
    line.runner.tick()
    for hour in range(1, 4):
        assert line.holds() == [("usage_limit", "codex", NOW + timedelta(hours=hour, minutes=1))]
        line.after(minutes=59)
        assert line.states(line.working) == [State.PAUSED_LIMIT] * 3
        line.after(minutes=1)
        assert line.states([*line.working, waiting]) == [State.RUNNING] * 3 + [State.QUEUED]
        for run_id in line.working:
            line.print(run_id, "unknown reset")
        line.runner.tick()

    line.after(hours=1)
    line.print(line.working[0], "progress", "done")
    line.runner.tick()
    assert line.states([waiting]) == [State.QUEUED]
    line.after(minutes=1)
    assert line.states([waiting]) == [State.RUNNING]


def use_up(line: Line, provider: str, hours: int = 1) -> None:
    SqliteLimitRepository(line.database).upsert_limit(
        LimitWindow(
            provider=provider,
            account_id="default",
            window_kind="5h",
            remaining_pct=0.0,
            resets_at=NOW + timedelta(hours=hours),
            source="provider_telemetry",
            updated_at=NOW,
        )
    )


def test_every_reason_that_applies_is_shown_once(line: Line) -> None:
    waiting = [line.start(), line.start(OTHER), line.start(), line.start(OTHER)]
    line.print(line.working[0], "done")
    line.node.disk_full = line.node.image_missing = True
    use_up(line, "codex")
    use_up(line, "claude")

    line.runner.tick()

    reset = NOW + timedelta(hours=1, minutes=1)
    assert line.states(waiting) == [State.QUEUED] * 4
    assert line.holds() == [
        ("disk_full", None, None),
        ("image_missing", None, None),
        ("usage_limit", "codex", reset),
        ("usage_limit", "claude", reset),
    ]


@pytest.mark.parametrize("problem", ["disk_full", "image_missing", "usage_limit"])
def test_a_held_queue_asks_the_computer_as_often_for_many_runs_as_for_one(
    line: Line, monkeypatch: pytest.MonkeyPatch, problem: str
) -> None:
    asked: list[str] = []

    def count(name: str) -> None:
        answer = getattr(line.node, name)

        def ask(*args: object) -> object:
            asked.append(name)
            return answer(*args)

        monkeypatch.setattr(line.node, name, ask)

    def questions_of_a_pass() -> list[str]:
        asked.clear()
        line.runner.tick()
        return sorted(asked)

    line.start()
    line.print(line.working[0], "done")
    if problem == "usage_limit":
        use_up(line, "codex")
    else:
        setattr(line.node, problem, True)
    line.runner.tick()
    for name in ("is_available", "has_image", "check_disk_space_bytes"):
        count(name)

    for_one = questions_of_a_pass()
    waiting = [line.start() for _ in range(5)]

    assert set(for_one) == {"is_available", "has_image", "check_disk_space_bytes"}
    assert questions_of_a_pass() == for_one
    assert line.states(waiting) == [State.QUEUED] * 5


def test_a_run_stays_queued_when_podman_stops_answering_right_before_its_start(
    line: Line, monkeypatch: pytest.MonkeyPatch
) -> None:
    held, next_up = line.start(OTHER), line.start()
    use_up(line, "claude")
    line.print(line.working[0], "done")
    has_image = line.node.has_image

    def answer_for_the_last_time(image: str) -> bool:
        line.node.available = False
        return has_image(image)

    with monkeypatch.context() as patch:
        patch.setattr(line.node, "has_image", answer_for_the_last_time)
        line.runner.tick()

    assert line.states([held, next_up]) == [State.QUEUED] * 2
    assert line.holds() == []

    line.node.available = True
    line.runner.tick()
    assert line.states([held, next_up]) == [State.QUEUED, State.RUNNING]


@pytest.mark.parametrize(
    ("name", "kind"),
    [("check_disk_space_bytes", "disk_unchecked"), ("has_image", "image_unchecked")],
)
def test_a_check_that_fails_holds_the_queue_without_naming_a_wrong_reason(
    line: Line, monkeypatch: pytest.MonkeyPatch, name: str, kind: str
) -> None:
    def fail(_: object) -> None:
        if name == "check_disk_space_bytes":
            raise PermissionError("not allowed")

    for run_id in line.working:
        line.print(run_id, "done")
    line.runner.tick()
    with monkeypatch.context() as broken:
        broken.setattr(line.node, name, fail)
        waiting = [line.start(), line.start()]
        line.runner.tick()

        assert line.states(waiting) == [State.QUEUED] * 2
        assert line.holds() == [(kind, None, None)]

    line.runner.tick()
    assert line.states(waiting) == [State.RUNNING] * 2
    assert line.holds() == []


@pytest.mark.parametrize(
    ("workspaces_then_artifacts", "expected"),
    [
        ((PermissionError, DiskFullError), [("disk_unchecked", 0), ("disk_full", 1)]),
        ((DiskFullError, PermissionError), [("disk_full", 0), ("disk_unchecked", 1)]),
        ((DiskFullError, DiskFullError), [("disk_full", 0)]),
    ],
)
def test_the_disk_problems_of_both_folders_are_shown_together(
    line: Line,
    monkeypatch: pytest.MonkeyPatch,
    workspaces_then_artifacts: tuple[type[OSError], type[OSError]],
    expected: list[tuple[str, int]],
) -> None:
    storage = line.service.host.storage
    folders = (storage.workspaces, storage.artifacts)

    def fail(path: Path) -> None:
        raise workspaces_then_artifacts[folders.index(path)](f"problem at {path}")

    line.start()
    line.print(line.working[0], "done")
    monkeypatch.setattr(line.node, "check_disk_space_bytes", fail)
    line.runner.tick()

    shown = [(hold.kind, hold.message.split(" at ")[-1]) for hold in line.runner.queue_holds]
    assert shown == [(kind, str(folders[index])) for kind, index in expected]


def test_limits_are_read_only_when_a_queued_run_could_start(
    line: Line, monkeypatch: pytest.MonkeyPatch
) -> None:
    reads: list[None] = []
    read = SqliteSessionRepository.list_running_sessions

    def count(repository: SqliteSessionRepository) -> list[Session]:
        reads.append(None)
        return read(repository)

    monkeypatch.setattr(SqliteSessionRepository, "list_running_sessions", count)
    waiting = line.start()
    line.runner.tick()
    assert reads == []

    line.print(line.working[0], "done")
    line.node.available = False
    line.runner.tick()
    assert reads == []

    line.node.available = True
    line.runner.tick()
    assert line.states([waiting]) == [State.RUNNING]
    assert len(reads) == 1


def test_no_problem_is_shown_once_the_last_place_is_taken(line: Line) -> None:
    held, passing = line.start(OTHER), line.start()
    use_up(line, "claude")
    line.print(line.working[0], "done")

    line.runner.tick()

    assert line.states([held, passing]) == [State.QUEUED, State.RUNNING]
    assert line.holds() == []


def test_a_pause_that_is_saved_but_not_carried_out_holds_the_queue(
    line: Line, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(*_: object, **__: object) -> None:
        raise RuntimeError("Podman refused")

    waiting = line.start()
    with monkeypatch.context() as broken:
        broken.setattr(line.service.executor.containers, "stop_all", refuse)
        line.print(line.working[0], "id", "unknown reset")
    line.print(line.working[1], "done")

    line.runner.tick()

    assert line.direct.runs.step_sessions(line.working[0])[-1].ending
    assert line.states([line.working[1], waiting]) == [State.COMPLETED, State.QUEUED]


class CountingNode(FakeExecutionNode):
    def __init__(self) -> None:
        super().__init__()
        self.disk_checks = Semaphore(0)

    def check_disk_space_bytes(self, path: Path) -> int:
        self.disk_checks.release()
        return super().check_disk_space_bytes(path)


def wait_for_holds(client: TestClient, node: CountingNode, expected: list[object]) -> None:
    shown = None
    for _ in range(30):
        shown = client.get("/api/queue").json()["holds"]
        if shown == expected:
            return
        assert node.disk_checks.acquire(timeout=30), "The queue was not checked again"
    pytest.fail(f"The queue shows {shown}")


def _reason(client: TestClient, run: dict[str, object]) -> object:
    return client.get(f"/api/runs/{run['id']}").json()["reason"]


def test_only_the_runs_that_a_hold_keeps_waiting_are_named_while_places_are_free(
    line: Line,
) -> None:
    held = line.start()
    use_up(line, "codex", hours=3)
    line.after(seconds=1)
    assert line.runner.held_runs == {}

    line.print(line.working[0], "done")
    other = line.start(OTHER)
    line.after(seconds=1)
    [hold] = line.runner.queue_holds
    assert line.runner.held_runs == {held: hold}
    assert hold.until == NOW + timedelta(hours=3, minutes=1)
    assert line.states([other]) != [State.QUEUED]


@pytest.mark.parametrize("runner_api", [CountingNode], indirect=True)
def test_the_api_shows_the_reason_once_and_the_run_starts_when_it_is_gone(
    runner_api: tuple[TestClient, FakeExecutionNode, Database],
) -> None:
    client, execution, _ = runner_api
    assert client.get("/api/queue").json() == {"holds": []}
    execution.disk_full = True
    runs = [client.post("/api/runs", json={"task": "Do it"}).json() for _ in range(2)]
    assert [run["state"] for run in runs] == ["queued"] * 2

    held = {"kind": "disk_full", "provider": None, "message": "disk full", "until": None}
    assert isinstance(execution, CountingNode)
    wait_for_holds(client, execution, [held])
    assert [_reason(client, run) for run in runs] == [{"kind": "held", "hold": held}] * 2

    execution.lines = ["done"]
    execution.check_exit_code = 0
    execution.disk_full = False
    for run in runs:
        wait_for(client, str(run["id"]), "waiting_input")
    assert client.get("/api/queue").json() == {"holds": []}
    assert [_reason(client, run) for run in runs] == [None] * 2
