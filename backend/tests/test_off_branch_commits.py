from collections.abc import Callable
from pathlib import Path

import pytest

from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.models import OrchestratorRunState, RoundsExhaustedReason, Session
from support import Lifecycle
from test_orchestrator_runner import DirectRun, LoggingNode, git, start_direct_run
from test_stage_loops import ONE_STEP


class Loop:
    def __init__(self, lifecycle: Lifecycle, stored: tuple[Database, Session]) -> None:
        self.database = stored[0]
        self.node = LoggingNode()
        self.direct: DirectRun = start_direct_run(lifecycle[0], stored, self.node, ONE_STEP)
        self.repo = SqliteProjectRepository(stored[0]).get_project(stored[1].project_id).repo_path
        self.workspace = self.node.launched[0].workspace
        self.branch = self.direct.first().branch_name

    def commit(self, message: str) -> str:
        git(self.workspace, "commit", "--allow-empty", "-m", message)
        return git(self.workspace, "rev-parse", "HEAD")

    def finish_round(self) -> None:
        self.node.lines = ["done"]
        self.direct.service.consume_logs(self.direct.runs.step_sessions(self.direct.run.id)[-1].id)
        self.direct.runner.tick()

    def hand_over_red_commit(self) -> str:
        broken = self.commit("broken")
        self.finish_round()
        with self.database.write() as conn:
            conn.execute("UPDATE run_commits SET checks_passed = 0")
        self.direct.runner.tick()
        return broken

    def last_prompt(self) -> str:
        return self.node.launched[-1].command[-1]

    def state(self) -> OrchestratorRunState:
        return self.direct.runs.get_run(self.direct.run.id).state

    def fetched(self) -> list[str]:
        return git(self.repo, "rev-list", self.branch).splitlines()


@pytest.fixture
def loop(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Loop:
    return Loop(lifecycle, stored_session)


def test_an_amended_commit_comes_back_to_the_agent_and_no_commit_is_lost(loop: Loop) -> None:
    broken = loop.hand_over_red_commit()
    git(loop.workspace, "commit", "--amend", "--allow-empty", "-m", "fixed")
    amended = git(loop.workspace, "rev-parse", "HEAD")

    loop.finish_round()

    assert loop.state() == OrchestratorRunState.RUNNING
    assert len(loop.node.launched) == 3
    assert loop.last_prompt().startswith("Implement it.")
    assert f"Commit {broken} was handed over before" in loop.last_prompt()
    assert loop.fetched()[0] == broken

    git(loop.workspace, "merge", "-s", "ours", "-m", "join", broken)
    loop.finish_round()

    assert loop.state() == OrchestratorRunState.RUNNING
    assert len(loop.node.launched) == 3
    assert {broken, amended} <= set(loop.fetched())


def _own_branch(workspace: Path) -> None:
    git(workspace, "checkout", "-b", "feature")


def _detached(workspace: Path) -> None:
    git(workspace, "checkout", "--detach")


@pytest.mark.parametrize("leave", [_own_branch, _detached])
def test_commits_on_another_branch_come_back_and_are_fetched_after_a_merge(
    loop: Loop, leave: Callable[[Path], None]
) -> None:
    leave(loop.workspace)
    stray = loop.commit("off the run branch")

    loop.finish_round()

    assert loop.state() == OrchestratorRunState.RUNNING
    assert len(loop.node.launched) == 2
    assert f"Commit {stray}" in loop.last_prompt()
    assert loop.branch in loop.last_prompt()

    git(loop.workspace, "checkout", loop.branch)
    git(loop.workspace, "merge", stray)
    loop.finish_round()

    assert len(loop.node.launched) == 2
    assert loop.fetched()[0] == stray


def test_a_retry_that_stops_before_the_merge_does_not_lose_a_detached_commit(loop: Loop) -> None:
    _detached(loop.workspace)
    stray = loop.commit("off the run branch")
    loop.finish_round()
    prompt = loop.last_prompt()
    assert "you may switch branches" in prompt
    assert -1 < prompt.index("git branch <new name>") < prompt.index("Check out the branch")

    git(loop.workspace, "branch", "kept", stray)
    git(loop.workspace, "checkout", loop.branch)
    loop.finish_round()

    assert len(loop.node.launched) == 3
    assert f"Commit {stray} (refs/heads/kept)" in loop.last_prompt()


def test_an_agent_that_stays_off_the_branch_fails_the_run_after_the_round_cap(loop: Loop) -> None:
    _own_branch(loop.workspace)
    stray = loop.commit("off the run branch")
    for _ in range(5):
        loop.finish_round()

    run = loop.direct.runs.get_run(loop.direct.run.id)
    assert run.state == OrchestratorRunState.FAILED
    assert isinstance(run.failure, RoundsExhaustedReason)
    assert (run.failure.rounds, run.failure.cause) == (5, "off_branch")
    assert len(loop.node.launched) == 5
    assert git(loop.workspace, "rev-parse", "feature") == stray


def test_a_commit_of_yours_on_the_run_branch_still_fails_the_run(loop: Loop) -> None:
    loop.hand_over_red_commit()
    git(loop.repo, "checkout", loop.branch)
    git(loop.repo, "commit", "--allow-empty", "-m", "yours")
    yours = git(loop.repo, "rev-parse", "HEAD")
    git(loop.repo, "checkout", "main")
    loop.commit("fixed")

    loop.finish_round()

    run = loop.direct.runs.get_run(loop.direct.run.id)
    assert run.state == OrchestratorRunState.FAILED
    assert run.failure is not None and run.failure.kind == "branch_fetch_failed"
    assert loop.fetched()[0] == yours
    assert len(loop.node.launched) == 2
