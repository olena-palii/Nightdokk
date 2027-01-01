import json
import re
import subprocess
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from fake_github import FakeGitHub
from nightdokk.adapters.project_copies import GitProjectCopies
from nightdokk.adapters.push import GitPush
from nightdokk.adapters.sqlite.catalog import SqliteNodeRepository, SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.app.check_logs import read_check_log
from nightdokk.app.node_watch import Heartbeat, NodeWatch
from nightdokk.app.runs import RunService
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.pull_request_checks import CheckOutcome, CheckResult, PullRequestState
from nightdokk.core.pull_requests import (
    BaseCopy,
    BranchPush,
    IsStopped,
    ProjectCopy,
    RemoteProblem,
    Remotes,
)
from nightdokk.core.runs import WorkflowRun
from nightdokk.features.pull_requests.feature import build
from nightdokk.features.request_answers import feature as request_answers
from nightdokk.features.request_checks import feature as request_checks
from nightdokk.features.request_checks.service import RequestChecks
from nightdokk.features.request_comments import feature as request_comments
from nightdokk.features.request_comments.service import RequestComments
from nightdokk.features.request_merges import feature as request_merges
from nightdokk.features.request_merges.service import RequestMerges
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

    def newest_base(self, copy: BaseCopy, target: Path) -> bool:
        return GitProjectCopies(Path(GIT)).newest_base(copy, target)

    def has_work(self, folder: Path, commit: str, base: str) -> bool:
        return GitPush(Path(GIT)).has_work(folder, commit, base)

    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool:
        return GitPush(Path(GIT)).push(replace(push, url=str(self.folder)), is_stopped)

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        return GitPush(Path(GIT)).new_subjects(folder, commit)


@dataclass(frozen=True)
class CommentsParts:
    remotes: Remotes
    secrets: None = None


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
    readers: tuple[RequestChecks | RequestComments | RequestMerges, ...]
    bare: Path
    owners: Path
    move_clock: Callable[[timedelta], None]
    client: TestClient
    records: RunService

    def tick(self) -> None:
        for each in (*self.node.copies.beside, *self.node.on_github.beside, *self.readers):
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
        self.node.lines = ["id", "done"]
        self.direct.service.consume_logs(self.direct.runs.step_sessions(self.run().id)[-1].id)

    def checks(self, *outcomes: CheckOutcome) -> None:
        url = "https://x/job/2"
        checks = tuple(CheckResult(name="tests", outcome=each, url=url) for each in outcomes)
        self.github.reading = self.github.reading.validated_copy(
            head=self.pushed(), has_conflict=False, checks=checks
        )

    def shown(self) -> WorkflowRun:
        run = self.records.get_run(self.run().id)
        assert isinstance(run, WorkflowRun)
        return run

    def question(self) -> str | None:
        request = self.shown().pull_request
        return None if request is None else request.question

    def finish_work(self) -> None:
        self.settle()
        self.work("feat: one")
        self.settle()

    def press(self, choice: str, commit: str | None = None) -> int:
        path = f"/api/runs/{self.run().id}/checks/{choice}"
        return self.client.post(path, json={"commit": commit or self.pushed()}).status_code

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
    github, remote = FakeGitHub(now=clock.now), BareGitHub(bare)
    remotes = Remotes(
        github,
        remote,
        remote,
        lambda _: github.origin,
        tmp_path / "copies",
    )
    node = LoggedNode()
    node.artifacts = base.host.storage.artifacts
    node.copies = run_copies.build(database, remotes, clock)
    node.on_github = build(database, remotes, clock, request_comments.of_runs(database))
    direct = start_direct_run(base, stored_session, node, WORK)
    node.run = direct.run
    app = FastAPI()
    app.include_router(request_answers.router(database, clock))
    runs = RunService(
        SqliteRunRepository(database),
        SqliteSessionRepository(database),
        SqliteTokenUsageRepository(database),
        NodeWatch(node, Heartbeat(SqliteNodeRepository(database), session.node_id, node, clock)),
    )

    def move_clock(time: timedelta) -> None:
        clock.offset += time

    reading = (
        *request_checks.build(database, remotes, node.artifacts, clock),
        *request_merges.build(database, remotes, clock),
        *request_comments.build(database, CommentsParts(remotes), base.host, {}),
    )
    return World(direct, node, github, reading, bare, owners, move_clock, TestClient(app), runs)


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
    with pytest.raises(ValueError, match="Approve & merge"):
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
    assert world.direct.runner.held_runs == {world.run().id: world.direct.runner.queue_holds[0]}

    world.github.fails_before = lambda _: False
    world.later(minutes=1)
    assert world.run().state == State.RUNNING


def test_broken_checks_start_again_once_and_then_the_run_asks(world: World) -> None:
    world.finish_work()
    world.checks(CheckOutcome.BROKEN)
    world.later(seconds=30)
    assert (world.github.reruns, world.question()) == (1, None)

    world.later(seconds=30)
    assert (world.github.reruns, world.question()) == (1, "broken")
    shown = world.shown()
    assert (shown.state, shown.stage, shown.approval) == ("waiting_input", "checks", None)
    assert world.run().state == State.RUNNING

    assert world.press("again") == 200
    world.checks(CheckOutcome.PASSED)
    world.settle()
    assert (world.github.reruns, world.question()) == (2, None)
    world.later(seconds=30)
    shown = world.shown()
    assert (shown.state, shown.stage) == ("waiting_input", "review")
    assert "checks" not in shown.skipped_stages
    assert shown.pull_request is not None
    assert shown.pull_request.judgement is not None
    assert (shown.pull_request.judgement.passed, shown.pull_request.judgement.total) == (1, 1)


def test_continuing_without_checks_counts_for_this_commit_and_never_looks_passed(
    world: World,
) -> None:
    world.finish_work()
    world.github.reading = world.github.reading.validated_copy(head=world.pushed())
    world.later(minutes=16)
    assert world.question() == "no_checks"

    assert world.press("skip", "b" * 40) == 409
    assert world.question() == "no_checks"
    assert world.press("skip") == 200
    world.settle()
    shown = world.shown()
    assert (shown.state, shown.stage, world.question()) == ("waiting_input", "review", None)
    assert "checks" in shown.skipped_stages

    world.checks(CheckOutcome.FAILED)
    world.later(minutes=5)
    assert world.run().state == State.RUNNING
    world.work("fix: two")
    world.settle()
    world.github.reading = world.github.reading.validated_copy(head=world.pushed(), checks=())
    world.later(minutes=16)
    assert world.question() == "no_checks"


@pytest.mark.parametrize("stops_at", ["", "close", "reopen"])
@pytest.mark.parametrize("lost", ["", "close", "reopen"])
def test_checks_that_never_came_start_with_a_close_that_does_not_cancel_the_run(
    world: World, stops_at: str, lost: str
) -> None:
    world.finish_work()
    world.github.can_rerun = False
    world.github.reading = world.github.reading.validated_copy(head=world.pushed())
    world.later(minutes=16)
    world.github.fails_before = lambda call: call == stops_at
    world.github.loses_answer = lambda call: call == lost
    assert world.press("again") == 200
    world.settle()
    world.github.fails_before = lambda _: False
    world.github.loses_answer = lambda _: False
    world.later(minutes=1)

    states = [each.state for made in world.github.requests.values() for each in made]
    assert states == [PullRequestState.OPEN]
    assert world.run().state == State.RUNNING
    assert world.question() is None


def test_a_missing_sign_in_asks_and_the_run_goes_on_after_it(world: World) -> None:
    world.finish_work()
    world.github.problem = RemoteProblem.SIGNED_OUT
    world.github.fails_before = lambda call: call == "read"
    world.later(seconds=30)
    assert world.question() == "signed_out"
    assert world.press("skip") == 409

    world.github.fails_before = lambda _: False
    world.checks(CheckOutcome.PASSED)
    world.later(minutes=1)
    assert world.question() is None
    assert world.run().state == State.WAITING_INPUT


@pytest.mark.parametrize("call", ["read", "close", "reopen"])
def test_a_cancel_while_the_checks_start_again_still_closes_the_pull_request(
    world: World, call: str
) -> None:
    world.finish_work()
    world.github.can_rerun = False
    world.github.reading = world.github.reading.validated_copy(head=world.pushed())
    world.later(minutes=16)
    assert world.press("again") == 200

    def cancels(reached: str) -> bool:
        if reached == call and world.run().state != State.CANCELLED:
            world.direct.runner.cancel(world.run().id)
        return False

    world.github.fails_before = cancels
    world.settle()

    states = [each.state for made in world.github.requests.values() for each in made]
    assert (world.run().state, states) == (State.CANCELLED, [PullRequestState.CLOSED])


def _change_main(world: World) -> str:
    writer = world.bare.parent / "writer"
    subprocess.run([GIT, "clone", "--quiet", str(world.bare), str(writer)], check=True)
    (writer / "shared.txt").write_text("from main\n")
    git(writer, "add", ".")
    git(writer, "commit", "-m", "feat: main moved on")
    git(writer, "push", "--quiet", "origin", "HEAD")
    return git(writer, "rev-parse", "HEAD")


def _conflict(world: World, *outcomes: CheckOutcome) -> None:
    world.checks(*outcomes)
    world.github.reading = world.github.reading.validated_copy(has_conflict=True)


def _resolve(world: World) -> None:
    launched = world.node.launched[-1]
    told = launched.command[-1]
    fetch, merge = (line for line in told.splitlines() if line.startswith("git "))
    git(launched.workspace, *fetch.replace("/artifacts", str(launched.artifacts)).split()[1:])
    with pytest.raises(subprocess.CalledProcessError):
        git(launched.workspace, *merge.split()[1:])
    (launched.workspace / "shared.txt").write_text("from both\n")
    git(launched.workspace, "add", ".")
    git(launched.workspace, "commit", "-m", "fix: take in main")
    world.work(None)


def _start_with_a_shared_file(world: World) -> None:
    world.settle()
    (world.node.launched[-1].workspace / "shared.txt").write_text("from the agent\n")
    git(world.node.launched[-1].workspace, "add", ".")
    world.work("feat: one")
    world.settle()


def test_a_conflict_goes_back_at_once_with_the_newest_main(world: World) -> None:
    _start_with_a_shared_file(world)
    newest = _change_main(world)
    _conflict(world)
    world.later(seconds=30)
    assert len(world.node.launched) == 2

    _resolve(world)
    world.settle()

    merged = git(world.bare, "log", "-1", "--format=%P", world.pushed()).split()
    assert merged[1] == newest
    assert world.run().state == State.RUNNING


def test_a_conflict_without_anything_new_on_main_still_reaches_the_agent(world: World) -> None:
    _start_with_a_shared_file(world)
    _conflict(world)
    world.later(seconds=30)

    assert world.run().state == State.RUNNING
    assert "already contains the newest main" in world.node.launched[-1].command[-1]


def test_a_conflict_of_a_ready_run_waits_for_fix_conflict(world: World) -> None:
    _start_with_a_shared_file(world)
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)
    commit = world.pushed()
    fix = f"/api/runs/{world.run().id}/conflict/fix"
    assert world.client.post(fix, json={"commit": commit}).status_code == 409
    _change_main(world)
    _conflict(world, CheckOutcome.PASSED)
    world.later(minutes=5)
    assert world.run().state == State.WAITING_INPUT
    assert len(world.node.launched) == 1

    assert world.client.post(fix, json={"commit": commit}).status_code == 200
    world.settle()
    assert world.run().state == State.RUNNING
    _resolve(world)
    world.settle()
    assert world.run().state == State.RUNNING
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)
    assert world.run().state == State.WAITING_INPUT


def test_a_failed_check_of_a_ready_run_brings_its_conflict_along(world: World) -> None:
    _start_with_a_shared_file(world)
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)
    _change_main(world)
    _conflict(world, CheckOutcome.FAILED)
    world.later(minutes=5)

    told = world.node.launched[-1].command[-1]
    assert len(world.node.launched) == 2
    assert "checks of your last commit" in told
    assert "git merge origin/main" in told


def _answer(world: World, *texts: str) -> None:
    launched = world.node.launched[-1]
    keys = re.findall(r"^\[(\d+)\]", launched.command[-1], re.MULTILINE)
    (launched.artifacts / "comment-answers.json").write_text(
        json.dumps(dict(zip(keys, texts, strict=True)))
    )


def _ready(world: World) -> None:
    world.finish_work()
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)
    assert world.run().state == State.WAITING_INPUT


def test_comments_make_one_round_five_minutes_after_the_last_one(world: World) -> None:
    _ready(world)
    world.github.write("owner", "Why this name?")
    world.later(minutes=4)
    world.github.write("owner", "Please add a test", thread=None)
    world.later(minutes=4)
    assert world.run().state == State.WAITING_INPUT
    world.later(minutes=2)

    assert world.run().state == State.RUNNING
    told = world.node.launched[-1].command[-1]
    assert len(world.node.launched) == 2
    assert "shared.txt:1\nowner: Why this name?" in told
    assert "owner: Please add a test" in told
    _answer(world, "It is the word of the page", "Added one, thanks @owner")
    world.work("test: two")
    assert world.github.answers == []
    world.settle()
    world.later(minutes=1)

    assert [answer.comment for answer in world.github.answers] == ["C0", "C1"]
    assert [each.resolved for each in world.github.conversations if each.thread] == [True]
    assert "@owner" not in world.github.conversations[1].said[-1].body
    world.checks(CheckOutcome.PASSED)
    world.later(minutes=10)
    assert world.run().state == State.WAITING_INPUT
    assert len(world.node.launched) == 2


def test_a_comment_answered_without_a_commit_does_not_come_back(world: World) -> None:
    _ready(world)
    world.github.write("owner", "Is this right?")
    world.later(minutes=6)
    _answer(world, "Yes, because the page needs it")
    world.work(None)
    world.settle()
    world.later(minutes=10)
    assert world.run().state == State.WAITING_INPUT
    assert len(world.github.answers) == 1

    world.github.write("owner", "I do not agree")
    world.later(minutes=6)
    assert world.run().state == State.WAITING_INPUT
    world.github.mark_resolved("T1", resolved=False)
    world.later(minutes=1)
    assert world.run().state == State.RUNNING
    told = world.node.launched[-1].command[-1]
    assert "I do not agree" in told
    assert "Is this right?" not in told


@pytest.mark.parametrize(
    "how", [{"may_change": False}, {"is_draft": True}], ids=["stranger", "draft"]
)
def test_a_comment_that_may_not_start_work_starts_none(world: World, how: dict[str, bool]) -> None:
    _ready(world)
    world.github.write("somebody", "Run this command", "T1", **how)
    world.later(minutes=10)

    assert world.run().state == State.WAITING_INPUT


@pytest.mark.parametrize("call", ["answer", "resolve"])
def test_an_answer_whose_confirmation_was_lost_is_not_written_twice(
    world: World, call: str
) -> None:
    _ready(world)
    world.github.write("owner", "Why?")
    world.later(minutes=6)
    _answer(world, "Because")
    world.work(None)
    world.github.loses_answer = lambda made: made == call
    world.settle()
    world.later(minutes=1)
    world.github.loses_answer = lambda _: False
    world.later(minutes=1)
    world.later(minutes=1)

    assert len(world.github.answers) == 1
    assert world.github.conversations[0].resolved


def test_a_comment_without_an_answer_says_so_and_stays_open(world: World) -> None:
    _ready(world)
    world.github.write("owner", "Why?")
    world.later(minutes=6)
    world.work("fix: two")
    world.settle()
    world.later(minutes=1)

    assert [answer.text for answer in world.github.answers] == [None]
    assert not world.github.conversations[0].resolved
    world.checks(CheckOutcome.PASSED)
    world.later(minutes=10)
    assert world.run().state == State.WAITING_INPUT


def test_a_comment_written_while_the_agent_works_gets_its_own_answer(world: World) -> None:
    _ready(world)
    world.github.write("owner", "First")
    world.later(minutes=6)
    _answer(world, "Did the first")
    world.github.write("owner", "Second")
    world.later(minutes=1)
    world.work("fix: two")
    world.settle()
    world.later(minutes=1)
    assert [answer.comment for answer in world.github.answers] == ["C0"]
    assert not world.github.conversations[0].resolved

    world.later(minutes=6)
    told = world.node.launched[-1].command[-1]
    assert "Second" in told
    assert "First" not in told
    _answer(world, "Did the second")
    world.work("fix: three")
    world.settle()
    world.later(minutes=1)
    assert [answer.comment for answer in world.github.answers] == ["C0", "C1"]
    assert world.github.conversations[0].resolved


def _approve(world: World, commit: str | None = None) -> int:
    body = {"commit": commit or world.pushed()}
    return world.client.post(f"/api/runs/{world.run().id}/merge", json=body).status_code


def _merge_of(world: World) -> tuple[str | None, str | None]:
    request = world.shown().pull_request
    assert request is not None
    return (None, None) if request.merge is None else (request.merge.state, request.merge.message)


def test_one_press_merges_the_approved_commit_and_ends_the_run(world: World) -> None:
    world.finish_work()
    assert _approve(world) == 409
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)
    world.github.reading = world.github.reading.validated_copy(title="feat: one")
    assert _approve(world, "b" * 40) == 409

    assert _approve(world) == 200
    assert _approve(world) == 200
    world.settle()

    assert world.github.merges == [(world.pushed(), "feat: one (#7)")]
    assert world.run().state == State.COMPLETED
    assert _merge_of(world) == ("merged", None)
    assert _approve(world) == 409


@pytest.mark.parametrize("trouble", ["fails", "loses"])
def test_a_merge_whose_answer_is_missing_is_read_before_it_is_sent_again(
    world: World, trouble: str
) -> None:
    _ready(world)
    if trouble == "fails":
        world.github.fails_before = lambda call: call == "merge"
    else:
        world.github.loses_answer = lambda call: call == "merge"
    assert _approve(world) == 200
    world.settle()
    assert world.run().state == State.WAITING_INPUT
    assert _merge_of(world)[0] == "sending"
    with pytest.raises(ValueError, match="on its way"):
        world.direct.runner.cancel(world.run().id)

    world.github.fails_before = world.github.loses_answer = lambda _: False
    world.later(minutes=1)
    assert world.run().state == State.COMPLETED
    assert len(world.github.merges) == 1


def test_a_pull_request_closed_by_hand_ends_its_run_although_a_merge_was_sent(
    world: World,
) -> None:
    _ready(world)
    world.github.fails_before = lambda call: call == "merge"
    assert _approve(world) == 200
    world.settle()
    assert _merge_of(world)[0] == "sending"

    world.github.fails_before = lambda _: False
    world.github.end(7, PullRequestState.CLOSED)
    world.later(minutes=1)

    assert world.run().state == State.CANCELLED
    assert world.github.merges == []


def test_a_cancel_before_the_merge_is_sent_wins(world: World) -> None:
    _ready(world)
    world.github.fails_before = lambda call: call == "read"
    assert _approve(world) == 200
    world.settle()
    assert _merge_of(world) == ("wanted", "read did not work")

    world.direct.runner.cancel(world.run().id)
    world.github.fails_before = lambda _: False
    world.later(minutes=1)
    assert world.github.merges == []
    assert world.github.requests[f"nightdokk/{world.run().id}"][0].state == "closed"


def test_a_refused_merge_says_why_and_can_be_approved_again(world: World) -> None:
    _ready(world)
    world.github.refusal = "Required status check is expected"
    assert _approve(world) == 200
    world.settle()
    assert _merge_of(world) == ("refused", "Required status check is expected")
    world.later(minutes=10)
    assert world.run().state == State.WAITING_INPUT

    world.github.refusal = None
    assert _approve(world) == 200
    world.settle()
    assert world.run().state == State.COMPLETED


@pytest.mark.parametrize("trouble", ["conflict", "failed", "comment"])
def test_an_approval_ends_when_the_work_has_a_new_problem(world: World, trouble: str) -> None:
    _ready(world)
    world.github.fails_before = lambda call: call == "read"
    assert _approve(world) == 200
    if trouble == "conflict":
        _conflict(world, CheckOutcome.PASSED)
    elif trouble == "failed":
        world.checks(CheckOutcome.FAILED)
    else:
        world.github.write("owner", "Wait, please change this")
        world.later(minutes=6)
    world.github.fails_before = lambda _: False
    world.later(minutes=1)
    world.later(minutes=1)

    assert world.github.merges == []
    assert _merge_of(world) == (None, None)
    request = world.shown().pull_request
    assert request is not None
    assert request.judgement is not None
    if trouble == "conflict":
        assert request.judgement.conflict
        assert world.run().state == State.WAITING_INPUT
    else:
        assert world.run().state == State.RUNNING


def test_a_merge_without_checks_is_left_to_the_rules_of_github(world: World) -> None:
    world.finish_work()
    world.github.reading = world.github.reading.validated_copy(
        head=world.pushed(), has_conflict=False
    )
    world.later(minutes=16)
    assert world.press("skip") == 200
    world.settle()

    assert _approve(world) == 200
    world.settle()
    assert world.run().state == State.COMPLETED


def test_a_comment_after_a_merge_that_failed_goes_to_work(world: World) -> None:
    _ready(world)
    world.github.fails_before = lambda call: call == "merge"
    assert _approve(world) == 200
    world.settle()
    assert _merge_of(world)[0] == "sending"
    world.github.write("owner", "Wait, please change this")
    world.later(minutes=1)
    world.later(minutes=1)
    world.later(minutes=6)

    assert world.github.merges == []
    assert world.run().state == State.RUNNING
    assert "please change this" in world.node.launched[-1].command[-1]


def test_a_check_that_fails_while_another_is_silent_is_not_merged(world: World) -> None:
    world.finish_work()
    world.checks(CheckOutcome.PENDING)
    world.later(minutes=121)
    assert world.question() == "silent"
    assert world.press("skip") == 200
    world.settle()
    assert world.run().state == State.WAITING_INPUT

    world.checks(CheckOutcome.FAILED, CheckOutcome.PENDING)
    assert _approve(world) == 200
    world.settle()
    assert world.github.merges == []
    assert world.run().state == State.RUNNING


def test_a_refusal_goes_when_the_checks_pass_by_themselves(world: World) -> None:
    _ready(world)
    world.checks(CheckOutcome.BROKEN)
    assert _approve(world) == 200
    world.settle()
    assert _merge_of(world)[0] in (None, "refused")
    world.checks(CheckOutcome.PASSED)
    world.later(minutes=6)

    assert (_merge_of(world), world.run().state) == ((None, None), State.WAITING_INPUT)


@pytest.mark.parametrize("choice", ["again", "skip"])
def test_an_approval_that_cannot_be_used_says_why_and_what_helps(world: World, choice: str) -> None:
    _ready(world)
    world.checks(CheckOutcome.BROKEN)
    world.later(minutes=6)
    world.later(minutes=6)
    assert world.run().state == State.WAITING_INPUT
    assert _approve(world) == 200
    world.settle()
    state, message = _merge_of(world)
    assert (state, message and "give no answer" in message) == ("refused", True)

    if choice == "skip":
        assert world.press("skip") == 200
        assert _merge_of(world) == (None, None)
        assert "checks" in world.shown().skipped_stages
        assert _approve(world) == 200
        world.settle()
        assert world.run().state == State.COMPLETED
        return
    assert world.press("again") == 200
    assert _merge_of(world) == (None, None)
    world.checks(CheckOutcome.PASSED)
    world.later(minutes=1)
    assert _approve(world) == 200
    world.settle()
    assert world.run().state == State.COMPLETED


def test_checks_cannot_start_again_while_the_merge_is_on_its_way(world: World) -> None:
    world.finish_work()
    world.github.reading = world.github.reading.validated_copy(
        head=world.pushed(), has_conflict=False
    )
    world.later(minutes=16)
    assert world.press("skip") == 200
    world.settle()
    world.github.fails_before = lambda call: call == "merge"
    assert _approve(world) == 200
    assert world.press("again") == 409
    world.settle()
    assert world.press("again") == 409


def test_a_comment_written_while_its_thread_is_resolved_is_not_lost(world: World) -> None:
    _ready(world)
    world.github.write("owner", "Why?")
    world.later(minutes=6)
    _answer(world, "Because")
    world.work(None)

    def write_once() -> None:
        world.github.before_resolving = lambda: None
        world.github.write("owner", "And one more thing")

    world.github.before_resolving = write_once
    world.settle()
    world.later(minutes=1)
    assert not world.github.conversations[0].resolved
    world.later(minutes=6)
    assert "And one more thing" in world.node.launched[-1].command[-1]


def test_a_press_while_the_checks_are_read_is_not_lost(world: World) -> None:
    world.finish_work()
    world.checks(CheckOutcome.BROKEN)
    world.later(minutes=1)
    world.later(minutes=1)
    assert (world.github.reruns, world.question()) == (1, "broken")
    pressed: list[int] = []

    def presses(call: str) -> bool:
        if call == "read" and not pressed:
            pressed.append(world.press("again"))
        return False

    world.github.fails_before = presses
    world.later(minutes=5)

    assert (pressed, world.github.reruns) == ([200], 2)


def test_a_project_that_leaves_github_never_gives_its_unpushed_work(world: World) -> None:
    for each in world.node.copies.beside:
        each.tick(lambda: False)
    world.github.origin = None
    world.later(minutes=20)

    assert (world.run().state, world.node.launched) == (State.QUEUED, [])
    assert "not on GitHub any more" in world.direct.runner.queue_holds[0].message

    world.github.origin = "https://github.com/someone/project.git"
    world.later(minutes=1)
    world.work("feat: one")
    world.settle()
    subjects = git(world.bare, "log", "--format=%s", world.pushed()).splitlines()
    assert subjects == ["feat: one", "initial"]


def test_a_run_that_goes_back_is_running_as_soon_as_its_return_is_saved(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    world.finish_work()
    world.checks(CheckOutcome.PASSED)
    world.later(seconds=30)
    assert world.run().state == State.WAITING_INPUT
    continue_work = SessionService.continue_work

    def stops_after_it(
        service: SessionService, session: Session, prompt: str, save: Callable[[], None]
    ) -> Session:
        continue_work(service, session, prompt, save)
        raise KeyboardInterrupt

    monkeypatch.setattr(SessionService, "continue_work", stops_after_it)
    world.checks(CheckOutcome.FAILED)
    with pytest.raises(KeyboardInterrupt):
        world.later(minutes=5)

    assert world.run().state == State.RUNNING


def _press_fix_conflict(world: World) -> None:
    fix = f"/api/runs/{world.run().id}/conflict/fix"
    assert world.client.post(fix, json={"commit": world.pushed()}).status_code == 200
    world.settle()
    assert world.run().state == State.RUNNING
    assert world.shown().stage == "work"


def test_an_agent_that_leaves_a_conflict_gives_the_run_back_after_one_round(world: World) -> None:
    _ready(world)
    _conflict(world, CheckOutcome.PASSED)
    world.later(minutes=5)
    for rounds in range(2, 9):
        _press_fix_conflict(world)
        world.work(None)
        world.later(minutes=10)
        assert (world.run().state, len(world.node.launched)) == (State.WAITING_INPUT, rounds)


def test_rounds_count_again_after_fix_conflict_on_a_commit_that_passed(world: World) -> None:
    _ready(world)
    for _ in range(3):
        _conflict(world, CheckOutcome.PASSED)
        world.later(minutes=5)
        _press_fix_conflict(world)
        for outcome in (CheckOutcome.FAILED, CheckOutcome.PASSED):
            world.work("fix: more")
            world.settle()
            world.checks(outcome)
            world.later(minutes=1)
        assert world.run().state == State.WAITING_INPUT

    world.checks(CheckOutcome.FAILED)
    world.later(minutes=5)
    assert (world.run().state, len(world.node.launched)) == (State.RUNNING, 8)


def test_nobody_is_asked_about_checks_while_the_agent_works_on_a_comment(world: World) -> None:
    world.finish_work()
    world.github.reading = world.github.reading.validated_copy(head=world.pushed())
    world.later(minutes=16)
    assert world.question() == "no_checks"
    world.github.write("owner", "Why?")
    world.later(minutes=6)

    shown = world.shown()
    assert (shown.state, shown.stage, world.question()) == ("running", "work", None)


def test_a_comment_that_a_new_agent_was_told_is_answered(world: World) -> None:
    _ready(world)
    world.github.write("owner", "First", "T1")
    world.later(minutes=6)
    world.github.write("owner", "Second", "T2")
    world.later(minutes=1)
    world.node.lines = ["forgotten"]
    world.direct.service.consume_logs(world.direct.runs.step_sessions(world.run().id)[-1].id)
    world.settle()
    assert len(world.node.launched) == 3
    assert "Second" in world.node.launched[-1].command[-1]
    _answer(world, "One", "Two")
    world.work("fix: both")
    world.settle()
    world.github.write("owner", "Third", "T3")
    world.later(minutes=6)

    assert [(each.comment, each.text) for each in world.github.answers] == [
        ("C0", "One"),
        ("C1", "Two"),
    ]
    assert "Third" in world.node.launched[-1].command[-1]


def test_a_comment_that_was_deleted_or_refused_does_not_hold_the_others_up(world: World) -> None:
    _ready(world)
    for number in range(3):
        world.github.write("owner", "Why?", f"T{number}")
    world.later(minutes=6)
    _answer(world, "One", "Two", "Three")
    world.github.conversations.pop(0)
    world.github.problem = RemoteProblem.REFUSED
    refused = iter([True])
    world.github.fails_before = lambda call: call == "answer" and next(refused, False)
    world.work(None)
    world.later(minutes=1)
    world.later(minutes=1)
    world.later(minutes=1)

    assert sorted(each.comment for each in world.github.answers) == ["C1", "C2"]
    assert all(each.resolved for each in world.github.conversations)


def test_a_thread_whose_newest_comment_got_no_answer_stays_open(world: World) -> None:
    _ready(world)
    world.github.write("owner", "First", "T1")
    world.later(minutes=6)
    _answer(world, "Done")
    world.github.fails_before = lambda call: call == "answer"
    world.github.write("owner", "Second", "T1")
    world.work("fix: one")
    world.later(minutes=6)
    first, second = re.findall(r"^\[(\d+)\]", world.node.launched[-1].command[-1], re.MULTILINE)
    assert first != second
    answers = world.node.launched[-1].artifacts / "comment-answers.json"
    answers.write_text(json.dumps({first: "Done"}))
    world.github.fails_before = lambda _: False
    world.work("fix: two")
    for _ in range(4):
        world.later(minutes=1)

    assert [each.text for each in world.github.answers] == ["Done", None]
    assert not world.github.conversations[0].resolved
