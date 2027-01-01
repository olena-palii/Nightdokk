import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import timedelta
from functools import partial
from pathlib import Path
from threading import Event
from uuid import UUID, uuid4

import pytest

from demo.fakes import NOW, FakeClock
from fake_github import FakeGitHub
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.app.check_logs import read_check_log
from nightdokk.core.models import OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_request_checks import CheckOutcome, CheckResult, PullRequestState
from nightdokk.core.pull_requests import (
    BaseCopy,
    BranchPush,
    IsStopped,
    ProjectCopy,
    RemoteError,
    RemoteProblem,
    Remotes,
)
from nightdokk.features.pull_requests.feature import build
from nightdokk.features.pull_requests.service import PullRequests
from nightdokk.features.request_checks import feature as request_checks
from nightdokk.features.request_checks.service import RequestChecks
from nightdokk.features.request_comments import feature as request_comments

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

    def has_work(self, folder: Path, commit: str, base: str) -> bool:
        raise AssertionError("Publishing does not ask for work")

    def newest_base(self, copy: BaseCopy, target: Path) -> bool:
        raise AssertionError("Publishing bundles nothing")

    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
        raise AssertionError("Publishing fetches no copy")

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        return ["tidy up", "feat(runs): open pull requests"]


@dataclass
class World:
    database: Database
    run: OrchestratorRun
    folder: Path
    remote: str | None = GITHUB
    github: FakeGitHub = field(default_factory=FakeGitHub)
    git: FakePush = field(default_factory=FakePush)
    clock: FakeClock = field(default_factory=FakeClock)
    service: PullRequests = field(init=False)
    reader: RequestChecks = field(init=False)
    add: Callable[[str], None] = field(init=False)

    def __post_init__(self) -> None:
        self.restart()

    def restart(self, remote_url: Callable[[Path], str | None] | None = None) -> None:
        remotes = Remotes(
            self.github,
            self.git,
            self.git,
            remote_url or (lambda _: self.remote),
            self.folder / "projects",
        )
        built = build(self.database, remotes, self.clock, request_comments.of_runs(self.database))
        artifacts = self.folder / "artifacts"
        (self.reader,) = request_checks.build(self.database, remotes, artifacts, self.clock)
        self.add = partial(built.requests.add, self.run.id)
        (self.service,) = built.beside

    def tick(self) -> None:
        self.service.tick(lambda: False)
        self.reader.tick(lambda: False)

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

    def judged(self) -> tuple[object, ...]:
        with self.database.connect() as conn:
            row = conn.execute(
                "SELECT judgement_json, state, problem FROM run_pull_requests"
            ).fetchone()
        verdict = None if row[0] is None else json.loads(row[0])["verdict"]
        return verdict, row[1], row[2]

    def after(self, **time: float) -> None:
        self.clock.offset += timedelta(**time)
        self.tick()

    def checks(self, *outcomes: CheckOutcome, head: str = ONE) -> None:
        self.github.reading = self.github.reading.validated_copy(
            head=head,
            has_conflict=False,
            checks=tuple(
                CheckResult(name=f"check {index}", outcome=outcome)
                for index, outcome in enumerate(outcomes)
            ),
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
def world(stored_session: tuple[Database, Session], tmp_path: Path) -> World:
    database, session = stored_session
    return World(database, a_run(database, session, uuid4()), tmp_path)


def test_a_handed_over_commit_gets_one_pull_request_and_the_next_one_goes_into_it(
    world: World,
) -> None:
    world.add(ONE)
    world.tick()
    assert world.row() == (ONE, 7, "open", None)
    world.add(TWO)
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
    world.add(ONE)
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
    world.add(ONE)
    world.tick()
    world.tick()

    assert world.states() == ["closed"]


def test_a_cancelled_run_without_a_pull_request_opens_none(world: World) -> None:
    world.add(ONE)
    world.set_state(OrchestratorRunState.CANCELLED)
    world.tick()

    assert world.row() == (None, None, "none", None)
    assert world.git.pushes == []


@pytest.mark.parametrize("ended", [PullRequestState.CLOSED, PullRequestState.MERGED])
def test_a_pull_request_that_ended_on_github_gets_no_push_and_no_successor(
    world: World, ended: PullRequestState
) -> None:
    world.add(ONE)
    world.tick()
    world.github.end(7, ended)
    world.add(TWO)
    world.later()

    assert world.row() == (ONE, 7, ended, None)
    assert world.git.branches == {world.branch: ONE}
    assert world.states() == [ended]


def test_a_problem_is_shown_and_tried_again_after_a_minute(world: World) -> None:
    world.git.problem = RemoteProblem.SIGNED_OUT
    world.add(ONE)
    world.tick()
    assert world.row() == (None, None, None, "signed_out")

    world.git.problem = None
    world.tick()
    assert world.row()[0] is None
    world.later()
    assert world.row() == (ONE, 7, "open", None)


def test_a_branch_with_a_foreign_commit_and_a_project_elsewhere_say_so(world: World) -> None:
    world.git.foreign = True
    world.add(ONE)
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
    world.add(ONE)
    world.service.tick(stopped.is_set)

    assert world.row() == (None, None, None, None)


def test_running_checks_are_read_every_30_seconds_and_finished_ones_every_5_minutes(
    world: World,
) -> None:
    world.add(ONE)
    world.checks(CheckOutcome.PASSED, CheckOutcome.PENDING)
    world.tick()
    assert world.judged() == ("waiting", "open", None)

    world.checks(CheckOutcome.PASSED, CheckOutcome.PASSED)
    world.after(seconds=29)
    assert world.judged() == ("waiting", "open", None)
    world.after(seconds=1)
    assert world.judged() == ("passed", "open", None)

    world.checks(CheckOutcome.PASSED, CheckOutcome.FAILED)
    world.after(minutes=4)
    assert world.judged() == ("passed", "open", None)
    world.after(minutes=1)
    assert world.judged() == ("failed", "open", None)


def test_a_failed_read_keeps_the_last_answer_and_is_tried_again_in_a_minute(world: World) -> None:
    world.add(ONE)
    world.checks(CheckOutcome.PENDING)
    world.tick()

    world.checks(CheckOutcome.PASSED)
    world.github.fails_before = lambda call: call == "read"
    world.after(seconds=30)
    assert world.judged() == ("waiting", "open", "unreachable")
    reads = world.github.reads
    world.after(seconds=59)
    assert world.github.reads == reads

    world.github.fails_before = lambda _: False
    world.after(seconds=1)
    assert world.judged() == ("passed", "open", None)


def test_a_restart_goes_on_with_the_saved_times(world: World) -> None:
    world.add(ONE)
    world.checks()
    world.tick()
    world.after(minutes=14)
    assert world.judged() == ("waiting", "open", None)

    world.restart()
    world.after(minutes=1)

    assert world.judged() == ("no_checks", "open", None)


def test_the_2_hours_count_from_the_start_of_the_newest_wait(world: World) -> None:
    world.service.add(world.run.id, ONE)
    world.checks(CheckOutcome.PASSED)
    world.tick()
    world.after(hours=3)

    world.checks(CheckOutcome.PENDING)
    world.after(minutes=5)
    assert world.judged() == ("waiting", "open", None)
    world.restart()
    world.after(minutes=119)
    assert world.judged() == ("waiting", "open", None)
    world.after(minutes=1)
    assert world.judged() == ("silent", "open", None)
    world.after(minutes=5)
    assert world.judged() == ("silent", "open", None)


def test_a_project_without_checks_keeps_its_answer(world: World) -> None:
    world.service.add(world.run.id, ONE)
    world.checks()
    world.tick()
    for _ in range(3):
        world.after(minutes=60)
        assert world.judged() == ("no_checks", "open", None)

    world.checks(CheckOutcome.PENDING)
    world.after(minutes=5)
    assert world.judged() == ("waiting", "open", None)


def test_the_answer_for_an_old_commit_does_not_count_for_the_new_one(world: World) -> None:
    world.add(ONE)
    world.checks(CheckOutcome.PASSED)
    world.tick()
    assert world.judged() == ("passed", "open", None)

    world.add(TWO)
    world.github.fails_before = lambda call: call == "read"
    world.tick()
    assert world.judged() == (None, "open", "unreachable")

    world.github.fails_before = lambda _: False
    world.after(minutes=1)
    assert world.judged() == ("waiting", "open", None)


@pytest.mark.parametrize("ended", [PullRequestState.CLOSED, PullRequestState.MERGED])
def test_a_pull_request_that_ended_by_hand_is_noticed_and_read_no_more(
    world: World, ended: PullRequestState
) -> None:
    world.add(ONE)
    world.checks(CheckOutcome.PASSED)
    world.tick()
    world.github.end(7, ended)

    world.after(minutes=5)
    assert world.judged() == (ended.value, ended.value, None)
    reads = world.github.reads
    world.after(minutes=10)

    assert world.github.reads == reads


def test_a_run_that_is_done_is_not_read(world: World) -> None:
    world.add(ONE)
    world.tick()
    reads = world.github.reads
    assert reads == 1

    world.set_state(OrchestratorRunState.COMPLETED)
    world.after(minutes=10)

    assert world.github.reads == reads


@pytest.mark.parametrize("fails", [False, True])
def test_an_answer_that_arrives_after_a_newer_commit_is_dropped(world: World, fails: bool) -> None:
    world.add(ONE)
    world.checks(CheckOutcome.PASSED)

    def hands_over(call: str) -> bool:
        if call == "read":
            world.add(TWO)
        return fails and call == "read"

    world.github.fails_before = hands_over
    world.tick()

    assert world.github.reads == 1
    assert world.judged() == (None, "open", None)


def test_a_run_cancelled_during_the_look_or_the_push_opens_no_pull_request(
    world: World,
) -> None:
    def cancelled_meanwhile(call: str) -> bool:
        if call == "find":
            world.set_state(OrchestratorRunState.CANCELLED)
        return False

    world.github.fails_before = cancelled_meanwhile
    world.add(ONE)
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

    world.add(ONE)
    world.restart(broken)
    world.tick()

    assert world.row() == (None, None, None, "local_git")


@pytest.mark.parametrize("state", [OrchestratorRunState.RUNNING, OrchestratorRunState.CANCELLED])
def test_a_pull_request_in_another_repository_is_not_forgotten(
    world: World, state: OrchestratorRunState
) -> None:
    world.add(ONE)
    world.tick()
    world.github.requests.clear()
    world.add(TWO)
    world.set_state(state)
    world.later()

    assert world.row() == (ONE, 7, "open", "elsewhere")
    assert world.states() == []
    assert len(world.git.pushes) == 1


def test_a_failed_check_is_saved_with_its_log_for_the_agent(world: World) -> None:
    SqliteOrchestratorRepository(world.database).record_head(world.run.id, ONE, handed_over=True)
    world.add(ONE)
    world.github.reading = world.github.reading.validated_copy(
        has_conflict=False,
        checks=(
            CheckResult(name="lint", outcome=CheckOutcome.PASSED, url="https://x/job/1"),
            CheckResult(name="tests", outcome=CheckOutcome.FAILED, url="https://x/job/2"),
        ),
    )
    world.github.logs = {"https://x/job/1": "fine", "https://x/job/2": "boom\n##[error]1 failed"}
    world.github.fails_before = lambda call: call == "log"
    world.tick()
    facts = SqliteOrchestratorRepository(world.database).run_facts
    assert facts(world.run.id).checks_passed == {}

    world.github.fails_before = lambda _: False
    world.after(minutes=1)

    assert facts(world.run.id).checks_passed == {ONE: False}
    log = read_check_log(world.folder / "artifacts", world.run.id, ONE)
    assert log == "The check tests failed. https://x/job/2\nboom\n##[error]1 failed\n"


def test_passed_checks_let_the_run_go_on(world: World) -> None:
    runs = SqliteOrchestratorRepository(world.database)
    runs.record_head(world.run.id, ONE, handed_over=True)
    world.add(ONE)
    world.checks(CheckOutcome.PASSED)
    world.tick()

    assert runs.run_facts(world.run.id).checks_passed == {ONE: True}


def test_a_pull_request_is_read_where_it_is_after_the_project_got_another_address(
    world: World,
) -> None:
    world.add(ONE)
    world.tick()
    world.remote = "https://github.com/someone/copy.git"
    world.github.end(7, PullRequestState.MERGED)
    world.after(seconds=30)

    assert world.row() == (ONE, 7, "merged", None)
