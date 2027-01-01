import subprocess
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass, replace
from pathlib import Path
from time import monotonic, sleep
from typing import Any
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from yaml import safe_load

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.catalog import (
    SqliteNodeRepository,
    SqliteProjectRepository,
    SqliteSnapshotRepository,
)
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.orchestrator_runner import (
    OrchestratorRepositories,
    OrchestratorRunner,
    Placement,
    StepHooks,
)
from nightdokk.app.queue_gate import QueueGate
from nightdokk.app.session_host import SessionStorage
from nightdokk.app.sessions import SessionService
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import (
    BranchFetch,
    BranchFetchFailedReason,
    OrchestratorRun,
    OrchestratorRunState,
    Session,
)
from nightdokk.core.orchestrator import parse_orchestrator_data
from nightdokk.core.ports import ContainerInfo, ContainerSpec, ErrorEvent, ProviderEvent
from nightdokk.core.run_capacity import MAX_WORKING_RUNS
from nightdokk.core.runs import WorkflowRun, build_runs
from nightdokk.core.state_machine import SessionState
from support import GIT, CancelDuringLaunch, Lifecycle, session_repositories

PIPELINE = """\
version: 1
name: review
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: plan
    agent: planner
    prompt: Write a plan.
    human_gate: true
    on_success: implement
  - id: implement
    agent: coder
    prompt: Implement the plan.
"""

RETRY_PIPELINE = """\
version: 1
name: retry
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: fix_loop
    agent: coder
    prompt: Fix the failure.
    on_failure: fix_loop
    max_retries: 1
"""


TWO_STEP_PIPELINE = """\
version: 1
name: build
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: implement
    agent: coder
    prompt: Implement it.
    on_success: verify
  - id: verify
    agent: reviewer
    prompt: Verify it.
    on_failure: verify
    max_retries: 1
"""


class TestProvider(FakeProvider):
    __test__ = False

    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]:
        if line.strip() == "failure":
            return (ErrorEvent("failed"),)
        return super().parse_stream_line(line)


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        [GIT, "-c", "user.name=Test", "-c", "user.email=t@example.com", *args],
        cwd=repo,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


class HandoffNode(FakeExecutionNode):
    handed_over: frozenset[str] = frozenset()

    def stream_logs(self, container_id: str) -> Iterator[str]:
        if container_id == "1" and self.lines == ["done"]:
            first = self.launched[0]
            (first.workspace / "predecessor.txt").write_text("committed")
            git(first.workspace, "add", "predecessor.txt")
            git(first.workspace, "commit", "-m", "step output")
            (first.artifacts / "PLAN.md").write_text("the approved plan")
            (first.artifacts / "skipped").symlink_to(first.artifacts / "PLAN.md")
        if container_id != "1" and len(self.launched) == 2:
            self.handed_over = frozenset(path.name for path in self.launched[1].artifacts.iterdir())
        yield from super().stream_logs(container_id)


@pytest.fixture
def runner_api(
    tmp_path: Path,
    request: pytest.FixtureRequest,
) -> Iterator[tuple[TestClient, FakeExecutionNode, str, Database]]:
    param: bool | type[FakeExecutionNode] = getattr(request, "param", True)
    enabled = param is not False
    repo = tmp_path / "repo"
    repo.mkdir()
    git(repo, "init", "-b", "main")
    git(repo, "commit", "--allow-empty", "-m", "initial")
    execution = HandoffNode() if isinstance(param, bool) else param()
    path = tmp_path / "dock.db"
    app = build_app(
        flags=FeatureFlags(yaml_orchestrator=enabled),
        database=DatabaseFiles(path),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=execution,
            providers={"codex": TestProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )
    with TestClient(app) as client:
        project = client.post("/api/projects", json={"name": "Test", "repo_path": str(repo)})
        assert project.status_code == 201
        yield client, execution, str(project.json()["id"]), Database(path)


def wait_for(client: TestClient, run_id: str, expected: str) -> None:
    deadline = monotonic() + 30
    while monotonic() < deadline:
        response = client.get(f"/api/orchestrators/{run_id}")
        assert response.status_code == 200
        if response.json()["state"] == expected:
            return
        sleep(0.03)
    pytest.fail(f"Run {run_id} did not reach {expected}")


def wait_for_fetches(client: TestClient) -> list[dict[str, Any]]:
    deadline = monotonic() + 30
    while True:
        sessions: list[dict[str, Any]] = client.get("/api/sessions").json()
        if all(entry["branch_fetch"] is not None for entry in sessions):
            return sessions
        assert monotonic() < deadline, "Step branches were not fetched"
        sleep(0.03)


def approve_shown_step(client: TestClient, run_id: str) -> Response:
    shown = client.get(f"/api/runs/{run_id}").json()["approval"]
    return client.post(f"/api/orchestrators/{run_id}/approve", json=shown)


def test_approval_and_handoff_in_one_workspace(
    runner_api: tuple[TestClient, FakeExecutionNode, str, Database],
) -> None:
    client, execution, project_id, database = runner_api
    execution.lines = ["done"]
    execution.check_exit_code = 0
    created = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": PIPELINE})
    assert created.status_code == 201, created.text
    run_id = str(created.json()["id"])
    wait_for(client, run_id, "waiting_input")
    assert len(execution.launched) == 1
    (execution.launched[0].artifacts / "stream.jsonl.gz.tmp").write_bytes(b"leftover")
    approved = approve_shown_step(client, run_id)
    assert approved.status_code == 200, approved.text
    wait_for(client, run_id, "completed")

    first, second = execution.launched
    assert first.workspace == second.workspace
    assert first.artifacts != second.artifacts
    assert (second.workspace / "predecessor.txt").read_text() == "committed"
    assert (second.artifacts / "PLAN.md").read_text() == "the approved plan"
    assert isinstance(execution, HandoffNode)
    assert "PLAN.md" in execution.handed_over
    assert not execution.handed_over & {"skipped", "stream.jsonl.gz.tmp"}
    assert git(second.workspace, "config", "--get", "remote.origin.pushurl") == "DISABLED"

    repo = first.workspace.parents[2] / "repo"
    step_commit = git(first.workspace, "rev-parse", "HEAD")
    sessions = wait_for_fetches(client)
    kinds = sorted(entry["branch_fetch"]["kind"] for entry in sessions)
    assert kinds == ["fetched", "up_to_date"]
    assert (
        git(repo, "for-each-ref", "--format=%(objectname)", "refs/heads/nightdokk") == step_commit
    )

    with database.connect() as conn:
        kind, payload = conn.execute(
            "SELECT kind, payload_json FROM config_snapshots WHERE id = ?",
            (created.json()["snapshot_id"],),
        ).fetchone()
    assert kind == "orchestrator"
    assert "Write a plan." in payload and "Implement the plan." in payload


class CommittingNode(FakeExecutionNode):
    draft_seen_by_retry = ""

    def stream_logs(self, container_id: str) -> Iterator[str]:
        if container_id.startswith("check-"):
            yield from super().stream_logs(container_id)
            return
        workspace = self.launched[int(container_id) - 1].workspace
        if container_id == "2":
            (workspace / "draft.txt").write_text("left uncommitted")
        if container_id == "3":
            self.draft_seen_by_retry = (workspace / "draft.txt").read_text()
        git(workspace, "commit", "--allow-empty", "-m", f"attempt {container_id}")
        yield "failure" if container_id == "2" else "done"


@pytest.mark.parametrize("runner_api", [CommittingNode], indirect=True)
def test_steps_and_retry_leave_every_commit_on_the_run_branch(
    runner_api: tuple[TestClient, FakeExecutionNode, str, Database],
) -> None:
    client, execution, project_id, _ = runner_api
    execution.check_exit_code = 0
    created = client.post(
        "/api/orchestrators", json={"project_id": project_id, "yaml": TWO_STEP_PIPELINE}
    )
    assert created.status_code == 201, created.text
    run_id = str(created.json()["id"])
    wait_for(client, run_id, "completed")
    sessions = wait_for_fetches(client)

    assert isinstance(execution, CommittingNode)
    assert execution.draft_seen_by_retry == "left uncommitted"
    branch = f"nightdokk/{run_id}"
    assert [entry["branch_name"] for entry in sessions] == [branch] * 3
    assert {entry["branch_fetch"]["kind"] for entry in sessions} <= {"fetched", "up_to_date"}
    assert len({spec.workspace for spec in execution.launched}) == 1
    repo = execution.launched[0].workspace.parents[2] / "repo"
    assert git(repo, "for-each-ref", "--format=%(refname:short)", "refs/heads").splitlines() == [
        "main",
        branch,
    ]
    assert git(repo, "log", "--format=%s", branch).splitlines() == [
        "attempt 3",
        "attempt 2",
        "attempt 1",
        "initial",
    ]


class AmendingSuccessorNode(FakeExecutionNode):
    def __init__(self, on_successor_start: Callable[[Path], None]) -> None:
        super().__init__()
        self._on_successor_start = on_successor_start

    def start_container(self, spec: ContainerSpec) -> str:
        if self.launched:
            self._on_successor_start(spec.workspace)
        return super().start_container(spec)


@dataclass(frozen=True)
class DirectRun:
    service: SessionService
    runner: OrchestratorRunner
    branches: BranchFetcher
    runs: SqliteOrchestratorRepository
    run: OrchestratorRun

    def first(self) -> Session:
        return self.runs.step_sessions(self.run.id)[0]

    def finish_first(self, execution: FakeExecutionNode) -> None:
        execution.lines = ["done"]
        self.service.consume_logs(self.first().id)


class LoggingNode(FakeExecutionNode):
    log: str | None = None
    checked = True
    containers_gone = False
    asked: list[tuple[UUID, str]]

    def __init__(self) -> None:
        super().__init__()
        self.asked = []

    def inspect_container(self, container_id: str) -> ContainerInfo:
        if self.containers_gone:
            raise RuntimeError(f"no such container: {container_id}")
        return super().inspect_container(container_id)

    def is_checked(self, _run_id: UUID) -> bool:
        return self.checked

    def check_log(self, run_id: UUID, commit: str) -> str | None:
        self.asked.append((run_id, commit))
        return self.log


def _check_log(execution: FakeExecutionNode) -> Callable[[UUID, str], str | None]:
    return execution.check_log if isinstance(execution, LoggingNode) else lambda _run, _commit: None


def _is_checked(execution: FakeExecutionNode) -> Callable[[UUID], bool]:
    return execution.is_checked if isinstance(execution, LoggingNode) else lambda _run: True


NO_ENVIRONMENT: Mapping[str, str] = {}


def start_direct_run(
    base: SessionService,
    stored: tuple[Database, Session],
    execution: FakeExecutionNode,
    pipeline: str,
) -> DirectRun:
    return start_direct_run_in(base, stored, execution, (pipeline, NO_ENVIRONMENT))


def start_direct_run_in(
    base: SessionService,
    stored: tuple[Database, Session],
    execution: FakeExecutionNode,
    pipeline_and_environment: tuple[str, Mapping[str, str]],
) -> DirectRun:
    pipeline, environment = pipeline_and_environment
    db, seed = stored
    projects = SqliteProjectRepository(db)
    service = SessionService(
        repositories=session_repositories(db),
        host=replace(base.host, execution=execution),
        providers={"codex": TestProvider()},
        image="test-image",
    )
    branches = BranchFetcher(
        repositories=session_repositories(db), host=service.host, environment=environment
    )
    runs = SqliteOrchestratorRepository(db)
    sessions = session_repositories(db).sessions
    gate = QueueGate(service.host, sessions, SqliteLimitRepository(db), "test-image")
    runner = OrchestratorRunner(
        repositories=OrchestratorRepositories(
            runs=runs,
            snapshots=SqliteSnapshotRepository(db),
            projects=projects,
            nodes=SqliteNodeRepository(db),
        ),
        sessions=service,
        placement=Placement(seed.node_id, MAX_WORKING_RUNS, gate),
        hooks=StepHooks(branches.fetch_once, _check_log(execution), _is_checked(execution)),
    )
    run = runner.start(parse_orchestrator_data(safe_load(pipeline)), seed.project_id, None)
    return DirectRun(service, runner, branches, runs, run)


def test_next_step_gets_the_clone_only_after_the_previous_fetch_is_recorded(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    db, seed = stored_session
    repo = SqliteProjectRepository(db).get_project(seed.project_id).repo_path
    recorded: list[BranchFetch | None] = []

    def amend(workspace: Path) -> None:
        recorded.append(direct.first().branch_fetch)
        git(workspace, "commit", "--amend", "--allow-empty", "-m", "rewritten by the next step")

    execution = AmendingSuccessorNode(amend)
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    git(execution.launched[0].workspace, "commit", "--allow-empty", "-m", "first step")
    direct.finish_first(execution)

    direct.runner.tick()
    direct.branches.tick()

    fetched = direct.first().branch_fetch
    assert recorded == [fetched]
    assert fetched is not None and fetched.kind == "fetched"
    assert git(repo, "log", "-1", "--format=%s", direct.first().branch_name) == "first step"


def test_a_run_waiting_for_a_usage_limit_is_left_as_it_is_on_every_tick(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    execution.lines = ["id", "quota"]
    direct.service.consume_logs(direct.first().id)

    direct.runner.tick()
    paused = direct.runner.get_run(direct.run.id)
    direct.runner.tick()

    assert paused.state == OrchestratorRunState.PAUSED_LIMIT
    assert direct.runner.get_run(direct.run.id) == paused
    assert direct.first().state == SessionState.PAUSED_LIMIT


def test_a_run_moves_on_after_podman_was_down_when_its_step_finished(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    direct.finish_first(execution)
    execution.available = False
    direct.branches.tick()
    direct.runner.tick()
    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.RUNNING
    assert len(execution.launched) == 1

    execution.available = True
    direct.branches.tick()
    direct.runner.tick()

    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.RUNNING
    assert len(execution.launched) == 2


def test_a_next_step_waits_when_podman_goes_away_after_the_commits_were_fetched(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    direct.finish_first(execution)
    direct.branches.tick()
    assert direct.first().branch_fetch is not None
    execution.available = False
    direct.runner.tick()
    direct.runner.tick()
    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.RUNNING
    assert len(direct.runs.step_sessions(direct.run.id)) == 1

    execution.available = True
    direct.runner.tick()

    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.RUNNING
    assert len(execution.launched) == 2


def test_a_step_cancelled_while_its_container_starts_cancels_the_run(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    direct.finish_first(execution)
    cancel = CancelDuringLaunch(direct.service, execution, monkeypatch)

    direct.runner.tick()
    cancel.thread.join(5)
    direct.runner.tick()

    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.CANCELLED
    assert "2" in execution.stopped


def run_stage(database: Database, run_id: UUID) -> str:
    (run,) = build_runs(SqliteRunRepository(database).get_run_records(run_id))
    assert isinstance(run, WorkflowRun)
    return run.stage


def test_a_new_commit_of_a_failed_step_sends_the_run_back_to_work(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    database = stored_session[0]
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    workspace = execution.launched[0].workspace
    git(workspace, "commit", "--allow-empty", "-m", "implemented")
    implemented = git(workspace, "rev-parse", "HEAD")
    direct.finish_first(execution)
    direct.runner.tick()
    assert run_stage(database, direct.run.id) == "checks"

    with database.write() as conn:
        conn.execute(
            "UPDATE run_commits SET checks_passed = 1, reviewed = 1 WHERE commit_sha = ?",
            (implemented,),
        )
    assert run_stage(database, direct.run.id) == "review"

    git(workspace, "commit", "--allow-empty", "-m", "verified badly")
    execution.lines = ["signed out"]
    direct.service.consume_logs(direct.runs.step_sessions(direct.run.id)[1].id)
    direct.runner.tick()

    assert run_stage(database, direct.run.id) == "work"
    with database.connect() as conn:
        head = conn.execute("SELECT commit_sha FROM run_heads").fetchone()[0]
    assert head == git(workspace, "rev-parse", "HEAD")


def test_the_handed_over_commit_is_the_steps_even_if_the_branch_moves_before_approval(
    runner_api: tuple[TestClient, FakeExecutionNode, str, Database],
) -> None:
    client, execution, project_id, database = runner_api
    execution.lines = ["done"]
    created = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": PIPELINE})
    run_id = str(created.json()["id"])
    wait_for(client, run_id, "waiting_input")
    workspace = execution.launched[0].workspace
    step_commit = git(workspace, "rev-parse", "HEAD")
    repo = workspace.parents[2] / "repo"
    git(repo, "branch", "-f", f"nightdokk/{run_id}", "main")

    assert approve_shown_step(client, run_id).status_code == 200
    wait_for(client, run_id, "running")

    with database.connect() as conn:
        heads = conn.execute("SELECT commit_sha FROM run_heads").fetchall()
    assert [row[0] for row in heads] == [step_commit]
    assert client.get(f"/api/runs/{run_id}").json()["stage"] == "checks"


@pytest.mark.parametrize("pipeline", [TWO_STEP_PIPELINE, RETRY_PIPELINE])
def test_run_fails_when_a_steps_commits_cannot_be_fetched(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], pipeline: str
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, pipeline)
    workspace = execution.launched[0].workspace
    git(workspace, "checkout", "-b", "stray")
    git(workspace, "commit", "--allow-empty", "-m", "off the run branch")
    direct.finish_first(execution)

    direct.runner.tick()

    run = direct.runner.get_run(direct.run.id)
    assert run.state == OrchestratorRunState.FAILED
    link = direct.first().orchestrator
    assert link is not None and run.current_step_id == link.step_id
    assert isinstance(run.failure, BranchFetchFailedReason)
    assert run.failure.step_id == link.step_id
    assert len(execution.launched) == 1
    assert workspace.exists()


def test_retries_stop_at_limit(
    runner_api: tuple[TestClient, FakeExecutionNode, str, Database],
) -> None:
    client, execution, project_id, _ = runner_api
    execution.lines = ["failure"]
    created = client.post(
        "/api/orchestrators", json={"project_id": project_id, "yaml": RETRY_PIPELINE}
    )
    assert created.status_code == 201
    wait_for(client, str(created.json()["id"]), "failed")
    assert len(execution.launched) == 2


def test_missing_graphics_capability_is_rejected(
    runner_api: tuple[TestClient, FakeExecutionNode, str, Database],
) -> None:
    client, execution, project_id, database = runner_api
    with database.write() as conn:
        conn.execute("""UPDATE nodes SET capabilities_json = '["cpu"]'""")
    pipeline = PIPELINE.replace("    human_gate: true", "    needs_graphics: true")
    response = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": pipeline})
    assert response.status_code == 422
    assert "xvfb or gpu" in response.json()["detail"]
    assert execution.launched == []


@pytest.mark.parametrize("runner_api", [False], indirect=True)
def test_feature_flag_disables_runs(
    runner_api: tuple[TestClient, FakeExecutionNode, str, Database],
) -> None:
    client, execution, project_id, _ = runner_api
    response = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": PIPELINE})
    assert response.status_code == 403
    assert execution.launched == []
