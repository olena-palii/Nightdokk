import os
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

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.catalog import (
    SqliteProjectRepository,
    SqliteSnapshotRepository,
)
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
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
from nightdokk.core.ports import ContainerInfo, ContainerSpec, ErrorEvent, ProviderEvent
from nightdokk.core.run_capacity import MAX_WORKING_RUNS
from nightdokk.core.run_profile import RunProfile
from nightdokk.core.run_pull_requests import NoPullRequests
from nightdokk.core.runs import WorkflowRun, build_runs
from nightdokk.core.secret_search import SecretSearchPort
from nightdokk.core.state_machine import SessionState
from nightdokk.features.pull_requests.feature import RunsOnGitHub
from nightdokk.features.run_copies.feature import CopiesForRuns
from support import GIT, CancelDuringLaunch, Lifecycle, session_repositories

WORK = RunProfile(
    name="build",
    provider="codex",
    mode="autonomous",
    agent="coder",
    prompt="Implement it.",
    needs_approval=False,
)
GATED = WORK.validated_copy(needs_approval=True)
BROKEN = "broken.txt"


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


class CheckedNode(FakeExecutionNode):
    def inspect_container(self, container_id: str) -> ContainerInfo:
        if container_id.startswith("check-"):
            check = self.checks[int(container_id.removeprefix("check-")) - 1]
            self.check_exit_code = int((check.workspace / BROKEN).exists())
        return super().inspect_container(container_id)


class HandoffNode(CheckedNode):
    handed_over: frozenset[str] = frozenset()
    draft_seen = ""

    def stream_logs(self, container_id: str) -> Iterator[str]:
        if container_id == "1":
            first = self.launched[0]
            (first.workspace / BROKEN).write_text("committed")
            git(first.workspace, "add", BROKEN)
            git(first.workspace, "commit", "-m", "attempt 1")
            (first.workspace / "draft.txt").write_text("left uncommitted")
            (first.artifacts / "PLAN.md").write_text("the plan")
            (first.artifacts / "skipped").symlink_to(first.artifacts / "PLAN.md")
            (first.artifacts / "stream.jsonl.gz.tmp").write_bytes(b"leftover")
            reports = first.artifacts / "reports" / "week"
            reports.mkdir(parents=True)
            (reports / "review.md").write_text("the review")
            (reports / "linked.md").symlink_to(first.artifacts / "PLAN.md")
            (reports / "linked").symlink_to(first.workspace)
            os.mkfifo(reports / "pipe")
        if container_id == "2":
            second = self.launched[1]
            self.handed_over = frozenset(
                path.relative_to(second.artifacts).as_posix()
                for path in second.artifacts.rglob("*")
            )
            self.draft_seen = (second.workspace / "draft.txt").read_text()
            git(second.workspace, "rm", "-q", BROKEN)
            git(second.workspace, "commit", "-m", "attempt 2")
        yield from super().stream_logs(container_id)


@pytest.fixture
def runner_api(
    tmp_path: Path,
    request: pytest.FixtureRequest,
) -> Iterator[tuple[TestClient, FakeExecutionNode, Database]]:
    node: type[FakeExecutionNode] = getattr(request, "param", HandoffNode)
    repo = tmp_path / "repo"
    repo.mkdir()
    git(repo, "init", "-b", "main")
    git(repo, "commit", "--allow-empty", "-m", "initial")
    execution = node()
    path = tmp_path / "dock.db"
    app = build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(path),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=execution,
            providers={"claude": TestProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=repo,
        ),
    )
    with TestClient(app) as client:
        yield client, execution, Database(path)


def wait_for(client: TestClient, run_id: str, expected: str) -> None:
    deadline = monotonic() + 30
    while monotonic() < deadline:
        response = client.get(f"/api/runs/{run_id}")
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
    return client.post(f"/api/runs/{run_id}/approve", json=shown)


def test_work_that_comes_back_goes_on_in_the_same_clone_and_waits_for_approval(
    runner_api: tuple[TestClient, FakeExecutionNode, Database],
) -> None:
    client, execution, database = runner_api
    execution.lines = ["done"]
    run_id = str(client.post("/api/runs", json={"task": "Do it"}).json()["id"])
    wait_for(client, run_id, "waiting_input")

    assert isinstance(execution, HandoffNode)
    first, second = execution.launched
    assert first.workspace == second.workspace
    assert first.artifacts != second.artifacts
    assert execution.draft_seen == "left uncommitted"
    assert (second.artifacts / "PLAN.md").read_text() == "the plan"
    assert (second.artifacts / "reports/week/review.md").read_text() == "the review"
    assert "PLAN.md" in execution.handed_over
    assert not execution.handed_over & {"skipped", "stream.jsonl.gz.tmp"}
    reports = {name for name in execution.handed_over if name.startswith("reports")}
    assert reports == {"reports", "reports/week", "reports/week/review.md"}
    assert git(second.workspace, "config", "--get", "remote.origin.pushurl") == "DISABLED"

    approved = approve_shown_step(client, run_id)
    assert (approved.status_code, approved.json()["state"]) == (200, "completed")
    sessions = wait_for_fetches(client)
    branch = f"nightdokk/{run_id}"
    assert [entry["branch_name"] for entry in sessions] == [branch] * 2
    assert [entry["branch_fetch"]["kind"] for entry in sessions] == ["fetched"] * 2
    repo = first.workspace.parents[2] / "repo"
    branches = git(repo, "for-each-ref", "--format=%(refname:short)", "refs/heads")
    assert branches.splitlines() == ["main", branch]
    subjects = git(repo, "log", "--format=%s", branch).splitlines()
    assert subjects == ["attempt 2", "attempt 1", "initial"]

    with database.connect() as conn:
        ((kind, payload),) = conn.execute("SELECT kind, payload_json FROM config_snapshots")
    assert kind == "orchestrator"
    assert "Do it" in payload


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

    def finish_with_failed_checks(self, execution: FakeExecutionNode, database: Database) -> None:
        git(execution.launched[0].workspace, "commit", "--allow-empty", "-m", "first work")
        self.finish_first(execution)
        self.runner.tick()
        with database.write() as conn:
            conn.execute("UPDATE run_commits SET checks_passed = 0")


class LoggingNode(FakeExecutionNode):
    log: str | None = None
    checked = True
    secrets: SecretSearchPort | None = None
    on_github: RunsOnGitHub = RunsOnGitHub(NoPullRequests())
    copies: CopiesForRuns = CopiesForRuns()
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
    profile: RunProfile = WORK,
) -> DirectRun:
    return start_direct_run_in(base, stored, execution, (profile, NO_ENVIRONMENT))


def start_direct_run_in(
    base: SessionService,
    stored: tuple[Database, Session],
    execution: FakeExecutionNode,
    profile_and_environment: tuple[RunProfile, Mapping[str, str]],
) -> DirectRun:
    profile, environment = profile_and_environment
    db, seed = stored
    projects = SqliteProjectRepository(db)
    github = execution if isinstance(execution, LoggingNode) else LoggingNode
    repositories = replace(session_repositories(db), copy_for_run=github.copies.copy_for_run)
    service = SessionService(
        repositories=repositories,
        host=replace(base.host, execution=execution),
        providers={"codex": TestProvider()},
        image="test-image",
    )
    branches = BranchFetcher(
        repositories=repositories,
        host=service.host,
        environment=environment,
        secrets=execution.secrets if isinstance(execution, LoggingNode) else None,
    )
    runs = SqliteOrchestratorRepository(db)
    gate = QueueGate(service.host, session_repositories(db), service.sign_ins, "test-image")
    runner = OrchestratorRunner(
        repositories=OrchestratorRepositories(
            runs=runs,
            snapshots=SqliteSnapshotRepository(db),
            projects=projects,
        ),
        sessions=service,
        placement=Placement(seed.node_id, MAX_WORKING_RUNS, gate),
        hooks=StepHooks(
            branches.fetch_once,
            _check_log(execution),
            _is_checked(execution),
            github.on_github.requests,
            github.copies.source,
        ),
    )
    run = runner.start(profile, seed.project_id)
    return DirectRun(service, runner, branches, runs, run)


def test_the_next_agent_gets_the_clone_only_after_the_previous_fetch_is_recorded(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    db, seed = stored_session
    repo = SqliteProjectRepository(db).get_project(seed.project_id).repo_path
    recorded: list[BranchFetch | None] = []

    def amend(workspace: Path) -> None:
        recorded.append(direct.first().branch_fetch)
        git(workspace, "commit", "--amend", "--allow-empty", "-m", "rewritten by the next agent")

    execution = AmendingSuccessorNode(amend)
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    direct.finish_with_failed_checks(execution, db)

    direct.runner.tick()
    direct.branches.tick()

    fetched = direct.first().branch_fetch
    assert recorded == [fetched]
    assert fetched is not None and fetched.kind == "fetched"
    assert git(repo, "log", "-1", "--format=%s", direct.first().branch_name) == "first work"


def test_a_run_waiting_for_a_usage_limit_is_left_as_it_is_on_every_tick(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    execution.lines = ["id", "quota"]
    direct.service.consume_logs(direct.first().id)

    direct.runner.tick()
    paused = direct.runner.get_run(direct.run.id)
    direct.runner.tick()

    assert paused.state == OrchestratorRunState.PAUSED_LIMIT
    assert direct.runner.get_run(direct.run.id) == paused
    assert direct.first().state == SessionState.PAUSED_LIMIT


def test_a_run_moves_on_after_podman_was_down_when_its_agent_finished(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    direct.finish_first(execution)
    execution.available = False
    direct.branches.tick()
    direct.runner.tick()
    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.RUNNING

    execution.available = True
    direct.branches.tick()
    direct.runner.tick()

    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.COMPLETED


def test_work_that_comes_back_waits_while_podman_is_away(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    direct.finish_with_failed_checks(execution, stored_session[0])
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
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    direct.finish_with_failed_checks(execution, stored_session[0])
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


def test_a_new_commit_of_a_failed_agent_sends_the_run_back_to_work(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    database = stored_session[0]
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    direct.finish_with_failed_checks(execution, database)
    direct.runner.tick()
    with database.write() as conn:
        conn.execute("UPDATE run_commits SET checks_passed = 1, reviewed = 1")
    assert run_stage(database, direct.run.id) == "checks"

    workspace = execution.launched[1].workspace
    git(workspace, "commit", "--allow-empty", "-m", "fixed badly")
    execution.lines = ["signed out"]
    direct.service.consume_logs(direct.runs.step_sessions(direct.run.id)[1].id)
    direct.runner.tick()

    assert run_stage(database, direct.run.id) == "work"
    assert direct.runner.get_run(direct.run.id).state == OrchestratorRunState.FAILED
    with database.connect() as conn:
        head = conn.execute("SELECT commit_sha FROM run_heads").fetchone()[0]
    assert head == git(workspace, "rev-parse", "HEAD")


def test_the_handed_over_commit_is_the_agents_even_if_the_branch_moves_before_approval(
    runner_api: tuple[TestClient, FakeExecutionNode, Database],
) -> None:
    client, execution, database = runner_api
    execution.lines = ["done"]
    run_id = str(client.post("/api/runs", json={"task": "Do it"}).json()["id"])
    wait_for(client, run_id, "waiting_input")
    workspace = execution.launched[-1].workspace
    handed_over = git(workspace, "rev-parse", "HEAD")
    repo = workspace.parents[2] / "repo"
    git(repo, "branch", "-f", f"nightdokk/{run_id}", "main")

    approved = approve_shown_step(client, run_id)

    assert (approved.status_code, approved.json()["state"]) == (200, "completed")
    with database.connect() as conn:
        heads = conn.execute("SELECT commit_sha FROM run_heads").fetchall()
    assert [row[0] for row in heads] == [handed_over]


def test_run_fails_when_the_commits_cannot_be_fetched(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    workspace = execution.launched[0].workspace
    git(workspace, "checkout", "-b", "stray")
    git(workspace, "commit", "--allow-empty", "-m", "off the run branch")
    direct.finish_first(execution)

    direct.runner.tick()

    run = direct.runner.get_run(direct.run.id)
    assert (run.state, run.current_step_id) == (OrchestratorRunState.FAILED, "implement")
    assert isinstance(run.failure, BranchFetchFailedReason)
    assert run.failure.step_id == "implement"
    assert len(execution.launched) == 1
    assert workspace.exists()
