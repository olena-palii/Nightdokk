from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import timedelta
from pathlib import Path
from threading import Event
from uuid import UUID, uuid4

import pytest

from demo.fakes import NOW, FakeClock
from fake_github import FakeGitHub
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.core.models import OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import (
    BranchPush,
    IsStopped,
    PullRequestState,
    RemoteError,
    RemoteProblem,
)
from nightdokk.features.pull_requests.feature import build
from nightdokk.features.pull_requests.service import PullRequests, Remotes

ONE, TWO = "a" * 40, "b" * 40
GITHUB = "https://github.com/someone/project.git"


@dataclass
class FakePush:
    branches: dict[str, str] = field(default_factory=dict[str, str])
    pushes: list[BranchPush] = field(default_factory=list[BranchPush])
    foreign: bool = False
    problem: RemoteProblem | None = None
    before_push: Callable[[], None] = lambda: None

    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool:
        self.before_push()
        if self.problem is not None:
            raise RemoteError(self.problem, "the push did not work")
        if self.foreign:
            return False
        self.branches[push.branch] = push.commit
        self.pushes.append(push)
        return True

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        return ["tidy up", "feat(runs): open pull requests"]


@dataclass
class World:
    database: Database
    run: OrchestratorRun
    remote: str | None = GITHUB
    github: FakeGitHub = field(default_factory=FakeGitHub)
    git: FakePush = field(default_factory=FakePush)
    clock: FakeClock = field(default_factory=FakeClock)
    service: PullRequests = field(init=False)

    def __post_init__(self) -> None:
        self.restart()

    def restart(self) -> None:
        remotes = Remotes(self.github, self.git, lambda _: self.remote)
        self.service = build(self.database, remotes, self.clock)

    def tick(self) -> None:
        self.service.tick(lambda: False)

    def later(self) -> None:
        self.clock.offset += timedelta(minutes=2)
        self.tick()

    def set_state(self, state: OrchestratorRunState) -> None:
        runs = SqliteOrchestratorRepository(self.database)
        runs.update_run(runs.get_run(self.run.id).validated_copy(state=state))

    def row(self) -> tuple[object, ...]:
        with self.database.connect() as conn:
            return tuple(
                conn.execute(
                    "SELECT published_commit, number, state, problem FROM run_pull_requests"
                ).fetchone()
            )

    @property
    def branch(self) -> str:
        return f"nightdokk/{self.run.id}"

    def states(self) -> list[str]:
        return [str(each.state) for each in self.github.requests.get(self.branch, [])]


def a_run(database: Database, session: Session, run_id: UUID) -> OrchestratorRun:
    run = OrchestratorRun(
        id=run_id,
        project_id=session.project_id,
        node_id=session.node_id,
        snapshot_id=session.snapshot_id,
        name="A task",
        current_step_id="work",
        state=OrchestratorRunState.RUNNING,
        created_at=NOW,
        updated_at=NOW,
    )
    SqliteOrchestratorRepository(database).create_run(run, ())
    return run


@pytest.fixture
def world(stored_session: tuple[Database, Session]) -> World:
    database, session = stored_session
    return World(database, a_run(database, session, uuid4()))


def test_a_handed_over_commit_gets_one_pull_request_and_the_next_one_goes_into_it(
    world: World,
) -> None:
    world.service.add(world.run.id, ONE)
    world.tick()
    assert world.row() == (ONE, 7, "open", None)
    world.service.add(world.run.id, TWO)
    world.later()

    assert world.row() == (TWO, 7, "open", None)
    assert world.git.branches == {world.branch: TWO}
    assert world.states() == ["open"]
    assert world.github.texts[0].title == "feat(runs): open pull requests"
    assert world.github.texts[0].base == "main"
    world.later()
    assert len(world.git.pushes) == 2


@pytest.mark.parametrize("call", ["open", "close"])
def test_a_lost_answer_and_a_restart_do_not_open_a_second_pull_request(
    world: World, call: str
) -> None:
    lost = [call]
    world.github.loses_answer = lambda said: said in lost and not lost.remove(said)
    world.service.add(world.run.id, ONE)
    world.tick()
    world.restart()
    world.later()
    assert world.states() == ["open"]
    world.set_state(OrchestratorRunState.CANCELLED)
    world.tick()
    world.restart()
    world.later()

    assert world.states() == ["closed"]
    assert world.row() == (ONE, 7, "closed", None)


def test_a_run_cancelled_before_its_result_was_saved_still_closes_it(world: World) -> None:
    def cancelled_meanwhile(call: str) -> bool:
        if call == "open":
            world.set_state(OrchestratorRunState.CANCELLED)
        return False

    world.github.loses_answer = cancelled_meanwhile
    world.service.add(world.run.id, ONE)
    world.tick()
    world.tick()

    assert world.states() == ["closed"]


def test_a_cancelled_run_without_a_pull_request_opens_none(world: World) -> None:
    world.service.add(world.run.id, ONE)
    world.set_state(OrchestratorRunState.CANCELLED)
    world.tick()

    assert world.row() == (None, None, "none", None)
    assert world.git.pushes == []


@pytest.mark.parametrize("ended", [PullRequestState.CLOSED, PullRequestState.MERGED])
def test_a_pull_request_that_ended_on_github_gets_no_push_and_no_successor(
    world: World, ended: PullRequestState
) -> None:
    world.service.add(world.run.id, ONE)
    world.tick()
    world.github.end(7, ended)
    world.service.add(world.run.id, TWO)
    world.later()

    assert world.row() == (ONE, 7, ended, None)
    assert world.git.branches == {world.branch: ONE}
    assert world.states() == [ended]


def test_a_problem_is_shown_and_tried_again_after_a_minute(world: World) -> None:
    world.git.problem = RemoteProblem.SIGNED_OUT
    world.service.add(world.run.id, ONE)
    world.tick()
    assert world.row() == (None, None, None, "signed_out")

    world.git.problem = None
    world.tick()
    assert world.row()[0] is None
    world.later()
    assert world.row() == (ONE, 7, "open", None)


def test_a_branch_with_a_foreign_commit_and_a_project_elsewhere_say_so(world: World) -> None:
    world.git.foreign = True
    world.service.add(world.run.id, ONE)
    world.tick()
    assert world.row() == (None, None, None, "branch_moved")
    assert world.states() == []

    world.remote = None
    world.later()
    assert world.row()[3] == "no_github"


def test_a_stop_of_nightdokk_is_no_problem_of_the_run(world: World) -> None:
    stopped = Event()

    def stop(_: str) -> bool:
        stopped.set()
        return True

    world.github.fails_before = stop
    world.service.add(world.run.id, ONE)
    world.service.tick(stopped.is_set)

    assert world.row() == (None, None, None, None)


def test_a_run_cancelled_during_the_look_or_the_push_opens_no_pull_request(
    world: World,
) -> None:
    def cancelled_meanwhile(call: str) -> bool:
        if call == "find":
            world.set_state(OrchestratorRunState.CANCELLED)
        return False

    world.github.fails_before = cancelled_meanwhile
    world.service.add(world.run.id, ONE)
    world.tick()
    assert world.git.pushes == []

    world.set_state(OrchestratorRunState.RUNNING)
    world.github.fails_before = lambda _: False
    world.git.before_push = lambda: world.set_state(OrchestratorRunState.CANCELLED)
    world.later()
    assert len(world.git.pushes) == 1
    assert world.states() == []


def test_a_project_folder_that_cannot_be_read_is_a_problem_of_the_run(world: World) -> None:
    def broken(_: Path) -> str:
        raise VcsError("the folder is gone")

    world.service.add(world.run.id, ONE)
    world.service = build(world.database, Remotes(world.github, world.git, broken), world.clock)
    world.tick()

    assert world.row() == (None, None, None, "local_git")


@pytest.mark.parametrize("state", [OrchestratorRunState.RUNNING, OrchestratorRunState.CANCELLED])
def test_a_pull_request_in_another_repository_is_not_forgotten(
    world: World, state: OrchestratorRunState
) -> None:
    world.service.add(world.run.id, ONE)
    world.tick()
    world.github.requests.clear()
    world.service.add(world.run.id, TWO)
    world.set_state(state)
    world.later()

    assert world.row() == (ONE, 7, "open", "elsewhere")
    assert world.states() == []
    assert len(world.git.pushes) == 1
