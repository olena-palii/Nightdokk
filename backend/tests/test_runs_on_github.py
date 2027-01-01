import subprocess
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import timedelta
from pathlib import Path

import pytest

from fake_github import FakeGitHub
from nightdokk.adapters.project_copies import GitProjectCopies
from nightdokk.adapters.push import GitPush
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.check_logs import read_check_log
from nightdokk.core.models import OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.pull_request_checks import CheckOutcome, CheckResult, PullRequestState
from nightdokk.core.pull_requests import BranchPush, IsStopped, ProjectCopy, RemoteProblem, Remotes
from nightdokk.features.pull_requests.feature import build
from nightdokk.features.request_checks import feature as request_checks
from nightdokk.features.request_checks.service import RequestChecks
from nightdokk.features.run_copies import feature as run_copies
from support import GIT, Lifecycle
from test_orchestrator_runner import WORK, DirectRun, LoggingNode, git, start_direct_run

State = OrchestratorRunState


@dataclass
class BareGitHub:
    folder: Path

    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
        assert copy.url == "https://github.com/someone/project.git"
        local = replace(copy, url=str(self.folder))
        GitProjectCopies(Path(GIT)).refresh(local, is_stopped)

    def has_work(self, folder: Path, commit: str, base: str) -> bool:
        return GitPush(Path(GIT)).has_work(folder, commit, base)

    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool:
        return GitPush(Path(GIT)).push(replace(push, url=str(self.folder)), is_stopped)

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        return GitPush(Path(GIT)).new_subjects(folder, commit)


class LoggedNode(LoggingNode):
    artifacts: Path

    def check_log(self, run_id: object, commit: str) -> str | None:
        return read_check_log(self.artifacts, self.run.id, commit)

    run: OrchestratorRun


@dataclass
class World:
    direct: DirectRun
    node: LoggedNode
    github: FakeGitHub
    request_checks: tuple[RequestChecks, ...]
    bare: Path
    owners: Path
    move_clock: Callable[[timedelta], None]

    def tick(self) -> None:
        for each in (*self.node.copies.beside, *self.node.on_github.beside, *self.request_checks):
            each.tick(lambda: False)
        self.direct.runner.tick()
        self.direct.branches.tick()

    def settle(self) -> None:
        for _ in range(4):
            self.tick()

    def later(self, **time: float) -> None:
        self.move_clock(timedelta(**time))
        self.settle()

    def run(self) -> OrchestratorRun:
        return self.direct.runs.get_run(self.direct.run.id)

    def work(self, subject: str | None) -> None:
        if subject is not None:
            git(self.node.launched[-1].workspace, "commit", "--allow-empty", "-m", subject)
        self.node.lines = ["done"]
        self.direct.service.consume_logs(self.direct.runs.step_sessions(self.run().id)[-1].id)

    def checks(self, outcome: CheckOutcome) -> None:
        check = CheckResult(name="tests", outcome=outcome, url="https://x/job/2")
        self.github.reading = self.github.reading.validated_copy(
            head=self.pushed(), has_conflict=False, checks=(check,)
        )

    def pushed(self) -> str:
        return git(self.bare, "rev-parse", f"refs/heads/nightdokk/{self.run().id}")


@pytest.fixture
def world(lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path) -> World:
    base, _, _, clock, _ = lifecycle
    database, session = stored_session
    owners = SqliteProjectRepository(database).get_project(session.project_id).repo_path
    bare = tmp_path / "github.git"
    subprocess.run([GIT, "clone", "--quiet", "--bare", str(owners), str(bare)], check=True)
    git(owners, "commit", "--allow-empty", "-m", "unfinished work of the owner")
    github, remote = FakeGitHub(), BareGitHub(bare)
    remotes = Remotes(
        github,
        remote,
        remote,
        lambda _: "https://github.com/someone/project.git",
        tmp_path / "copies",
    )
    node = LoggedNode()
    node.artifacts = base.host.storage.artifacts
    node.copies = run_copies.build(database, remotes, clock)
    node.on_github = build(database, remotes, clock)
    direct = start_direct_run(base, stored_session, node, WORK)
    node.run = direct.run

    def move_clock(time: timedelta) -> None:
        clock.offset += time

    reading = request_checks.build(database, remotes, node.artifacts, clock)
    return World(direct, node, github, reading, bare, owners, move_clock)


def test_a_run_waits_for_github_goes_back_and_ends_with_its_merge(world: World) -> None:
    before = git(world.owners, "for-each-ref")
    assert world.run().state == State.QUEUED
    assert world.node.launched == []
    world.settle()
    assert world.run().state == State.RUNNING
    world.work("feat: one")
    world.settle()

    first = world.pushed()
    subjects = git(world.bare, "log", "--format=%s", first).splitlines()
    assert subjects == ["feat: one", "initial"]
    assert [new.title for new in world.github.texts] == ["feat: one"]
    world.later(minutes=3)
    assert world.run().state == State.RUNNING

    world.checks(CheckOutcome.FAILED)
    world.github.logs = {"https://x/job/2": "##[error]it broke"}
    world.later(seconds=30)
    assert len(world.node.launched) == 2
    assert "##[error]it broke" in world.node.launched[1].command[-1]
    world.work("fix: two")
    world.settle()
    assert world.pushed() != first
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)

    assert world.run().state == State.WAITING_INPUT
    assert len(world.github.texts) == 1
    with pytest.raises(ValueError, match="on GitHub"):
        last = world.direct.runs.step_sessions(world.run().id)[-1]
        world.direct.runner.approve(world.run().id, last.id)
    world.github.end(7, PullRequestState.MERGED)
    world.later(minutes=5)
    assert world.run().state == State.COMPLETED
    assert git(world.owners, "for-each-ref") == before


def test_a_run_without_a_change_is_done_and_opens_nothing(world: World) -> None:
    world.settle()
    world.work(None)
    world.settle()

    assert world.run().state == State.COMPLETED
    assert world.github.requests == {}


def test_a_pull_request_closed_by_hand_stops_the_agent_that_works_on_it(world: World) -> None:
    world.settle()
    world.work("feat: one")
    world.settle()
    world.checks(CheckOutcome.FAILED)
    world.later(seconds=30)
    assert len(world.node.launched) == 2

    world.github.end(7, PullRequestState.CLOSED)
    world.later(minutes=5)

    assert world.run().state == State.CANCELLED


def test_checks_that_fail_later_send_a_waiting_run_back(world: World) -> None:
    world.settle()
    world.work("feat: one")
    world.settle()
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)
    assert world.run().state == State.WAITING_INPUT

    world.checks(CheckOutcome.FAILED)
    world.later(minutes=5)

    assert world.run().state == State.RUNNING
    assert len(world.node.launched) == 2


def test_a_run_waits_in_the_queue_with_the_reason_until_github_answers(world: World) -> None:
    world.github.fails_before = lambda call: call == "find"
    world.github.problem = RemoteProblem.SIGNED_OUT
    world.settle()
    assert world.run().state == State.QUEUED
    assert [hold.kind for hold in world.direct.runner.queue_holds] == ["github"]
    assert world.direct.runner.queue_holds[0].message == "find did not work"

    world.github.fails_before = lambda _: False
    world.later(minutes=1)
    assert world.run().state == State.RUNNING
