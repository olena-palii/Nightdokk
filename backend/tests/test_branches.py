import logging
import subprocess
from collections.abc import Iterable
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

import pytest

from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.retention import RetentionPolicy, RetentionService
from nightdokk.app.session_turns import SessionTurns
from nightdokk.core.forbidden import ENV_VAR
from nightdokk.core.models import BranchFetchDone, BranchFetchFailed, Session
from nightdokk.core.ports import AddedText
from nightdokk.core.secret_search import FoundSecret
from support import (
    GIT,
    Lifecycle,
    archive_now,
    cancel_now,
    come_back_to_life,
    run_jobs,
    session_repositories,
)


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        [GIT, "-c", "user.name=Test", "-c", "user.email=t@example.com", *args],
        cwd=repo,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


class Harness:
    def __init__(self, lifecycle: Lifecycle, db: Database, root: Path) -> None:
        self.service, self.session, self.execution, self.clock, _ = lifecycle
        self.db = db
        projects = SqliteProjectRepository(db)
        self.repo = projects.get_project(self.session.project_id).repo_path
        self.workspace = self.service.host.storage.workspace(self.session)
        self.sessions = SqliteSessionRepository(db)
        self.branches = BranchFetcher(
            repositories=session_repositories(db),
            host=self.service.host,
            environment={},
        )
        self.retention = RetentionService(
            repository=SqliteRetentionRepository(db),
            branches=self.branches,
            host=self.service.host,
            policy=RetentionPolicy(backups=root / "backups"),
        )
        self.execution.running = True
        self.service.start(self.session, "hello")
        self.commit = self.commit_work()

    def commit_work(self) -> str:
        git(self.workspace, "commit", "--allow-empty", "-m", "agent work")
        return git(self.workspace, "rev-parse", "HEAD")

    def finish(self) -> None:
        self.execution.lines = ["done\n"]
        self.service.consume_logs(self.session.id)

    def stored(self) -> Session:
        return self.service.get_session(self.session.id)

    def branch_heads(self) -> list[str]:
        pattern = f"refs/heads/{self.session.branch_name}"
        return git(self.repo, "for-each-ref", "--format=%(objectname)", pattern).splitlines()


@pytest.fixture
def harness(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> Harness:
    return Harness(lifecycle, stored_session[0], tmp_path)


@pytest.mark.parametrize(
    "outcome", ["completed", "failed", "cancelled", "container_lost", "archived"]
)
def test_every_finished_session_is_fetched(harness: Harness, outcome: str) -> None:
    harness.branches.tick()
    assert harness.stored().branch_fetch is None
    assert harness.branch_heads() == []

    match outcome:
        case "completed":
            harness.finish()
        case "failed":
            harness.execution.lines = ["x" * 65]
            harness.service.consume_logs(harness.session.id)
        case "cancelled":
            cancel_now(harness.service, harness.session.id)
        case "archived":
            harness.execution.lines = ["id\n", "wait\n"]
            harness.service.consume_logs(harness.session.id)
            harness.branches.tick()
            assert harness.branch_heads() == []
            archive_now(harness.service, harness.session.id)
        case _:
            harness.service.fail_missing_container(harness.stored())
    harness.branches.tick()

    assert harness.branch_heads() == [harness.commit]
    assert harness.stored().branch_fetch == BranchFetchDone(
        kind="fetched", at=harness.clock.now(), head=harness.commit
    )
    assert "1" in harness.execution.stopped
    assert harness.workspace.exists()


class NoSearch:
    def is_ready(self) -> bool:
        return False

    def find(self, texts: Iterable[AddedText]) -> list[FoundSecret]:
        raise AssertionError("A session of its own is not searched")


def test_a_session_of_its_own_does_not_wait_for_the_search_for_secrets(harness: Harness) -> None:
    fetcher = BranchFetcher(
        repositories=session_repositories(harness.db),
        host=harness.service.host,
        environment={},
        secrets=NoSearch(),
    )
    harness.finish()

    fetcher.tick()

    assert harness.branch_heads() == [harness.commit]


def _refuse(_: str) -> None:
    raise RuntimeError("podman stop failed")


def test_an_archive_that_waits_never_makes_the_fetch_fail(
    harness: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    harness.finish()
    come_back_to_life(harness.execution)
    with monkeypatch.context() as patch:
        patch.setattr(harness.execution, "stop_container", _refuse)
        assert harness.service.archive(harness.session.id).archiving
        run_jobs(harness.service)
        for _ in range(3):
            harness.branches.tick()
            harness.branches.fetch_once(harness.session.id)
        assert harness.stored().archiving
        assert harness.stored().branch_fetch is None

    harness.service.waiting_actions.carry_out_waiting()
    run_jobs(harness.service)
    assert harness.stored().archived_at is not None
    harness.branches.tick()
    assert harness.branch_heads() == [harness.commit]


def test_after_a_restart_the_fetch_waits_for_the_archive(harness: Harness) -> None:
    harness.finish()
    assert harness.service.archive(harness.session.id).archiving
    restarted = BranchFetcher(
        repositories=session_repositories(harness.db),
        host=replace(harness.service.host, turns=SessionTurns()),
        environment={},
    )

    restarted.tick()
    assert harness.stored().branch_fetch is None

    run_jobs(harness.service)
    restarted.tick()
    assert harness.branch_heads() == [harness.commit]


def test_fetched_branch_is_not_recreated_after_the_user_deletes_it(harness: Harness) -> None:
    harness.finish()
    harness.branches.tick()
    git(harness.repo, "branch", "-D", harness.session.branch_name)
    harness.branches.tick()
    archive_now(harness.service, harness.session.id)
    harness.clock.offset = timedelta(days=8)
    harness.retention.run()
    assert harness.branch_heads() == []
    assert not harness.workspace.exists()


def test_failed_fetch_is_recorded_and_keeps_workspace_until_a_retry_succeeds(
    harness: Harness, caplog: pytest.LogCaptureFixture
) -> None:
    harness.finish()
    git_directory, hidden = harness.repo / ".git", harness.repo / "unavailable"
    git_directory.rename(hidden)
    with caplog.at_level(logging.WARNING):
        harness.branches.tick()
    assert isinstance(harness.stored().branch_fetch, BranchFetchFailed)
    assert str(harness.session.id) in caplog.text

    archive_now(harness.service, harness.session.id)
    harness.clock.offset = timedelta(days=8)
    harness.retention.run()
    assert git(harness.workspace, "rev-parse", "HEAD") == harness.commit

    hidden.rename(git_directory)
    harness.retention.run()
    assert harness.branch_heads() == [harness.commit]
    assert not harness.workspace.exists()


def test_retention_keeps_workspace_with_commits_on_another_branch(harness: Harness) -> None:
    git(harness.workspace, "checkout", "-b", "feature")
    stray = harness.commit_work()
    harness.finish()
    harness.branches.tick()
    archive_now(harness.service, harness.session.id)
    harness.clock.offset = timedelta(days=8)
    harness.retention.run()

    result = harness.stored().branch_fetch
    assert isinstance(result, BranchFetchFailed)
    assert "refs/heads/feature" in result.error
    assert harness.branch_heads() == [harness.commit]
    assert git(harness.workspace, "rev-parse", "feature") == stray


def test_the_files_of_a_session_expire_only_after_its_archive(harness: Harness) -> None:
    harness.finish()
    harness.branches.tick()
    artifacts = harness.service.artifact_directory(harness.session.id)
    harness.clock.offset = timedelta(days=60)
    harness.retention.run()
    assert harness.workspace.exists()
    assert (artifacts / "stream.jsonl").exists()

    archive_now(harness.service, harness.session.id)
    kept: list[tuple[int, bool, bool]] = []
    for days in (6, 8, 29, 31):
        harness.clock.offset = timedelta(days=60 + days)
        harness.retention.run()
        kept.append((days, harness.workspace.exists(), artifacts.exists()))
    assert kept == [(6, True, True), (8, False, True), (29, False, True), (31, False, False)]


def test_retention_fetches_before_deleting_an_unattempted_session(harness: Harness) -> None:
    harness.finish()
    archive_now(harness.service, harness.session.id)
    harness.clock.offset = timedelta(days=8)
    harness.retention.run()
    assert harness.branch_heads() == [harness.commit]
    assert not harness.workspace.exists()


def test_uncommitted_changes_are_not_fetched_and_expire_with_the_workspace(
    harness: Harness,
) -> None:
    (harness.workspace / "draft.txt").write_text("not committed")
    harness.finish()
    harness.branches.tick()
    assert (harness.workspace / "draft.txt").exists()
    assert git(harness.repo, "ls-tree", "--name-only", harness.session.branch_name) == ""
    archive_now(harness.service, harness.session.id)
    harness.clock.offset = timedelta(days=8)
    harness.retention.run()
    assert not harness.workspace.exists()


def test_session_without_workspace_is_settled_once(harness: Harness) -> None:
    cancel_now(harness.service, harness.session.id)
    harness.workspace.rename(harness.workspace.with_name("gone"))
    harness.branches.tick()
    result = harness.stored().branch_fetch
    assert result is not None and result.kind == "no_workspace"
    assert harness.sessions.list_unfetched_sessions() == []


def test_commits_are_fetched_once_podman_answers_again(harness: Harness) -> None:
    harness.finish()
    harness.execution.available = False
    harness.branches.tick()
    assert harness.stored().branch_fetch is None
    assert harness.branch_heads() == []

    harness.execution.available = True
    harness.branches.tick()

    assert harness.branch_heads() == [harness.commit]


def test_daily_maintenance_backs_up_and_keeps_an_unfetched_clone_while_podman_is_down(
    harness: Harness, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    harness.finish()
    harness.retention.set_auto_backup(True)
    before = set((tmp_path / "backups").iterdir())
    harness.clock.offset = timedelta(days=8)
    harness.execution.available = False
    asked: list[str] = []
    monkeypatch.setattr(harness.execution, "stop_container", asked.append)

    harness.retention.run()

    assert set((tmp_path / "backups").iterdir()) - before
    assert harness.workspace.exists()
    assert harness.stored().branch_fetch is None
    assert asked == []


def test_podman_answering_again_right_after_the_check_does_not_fail_the_fetch(
    harness: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    harness.finish()
    answers = iter([False])
    monkeypatch.setattr(harness.execution, "is_available", lambda: next(answers, True))

    harness.branches.tick()
    assert harness.stored().branch_fetch is None

    harness.branches.tick()
    assert harness.branch_heads() == [harness.commit]


@pytest.mark.parametrize(("failures", "kind"), [(2, "fetched"), (4, "failed")])
def test_a_container_that_cannot_be_stopped_is_tried_in_two_rounds_before_the_fetch_fails(
    harness: Harness, monkeypatch: pytest.MonkeyPatch, failures: int, kind: str
) -> None:
    harness.finish()
    come_back_to_life(harness.execution)
    stop = harness.execution.stop_container
    refused: list[str] = []

    def refuse(container_id: str) -> None:
        if len(refused) < failures:
            refused.append(container_id)
            raise RuntimeError("podman stop failed")
        stop(container_id)

    monkeypatch.setattr(harness.execution, "stop_container", refuse)

    harness.branches.tick()
    assert harness.stored().branch_fetch is None

    harness.branches.tick()
    fetch = harness.stored().branch_fetch
    assert fetch is not None and fetch.kind == kind


def test_a_commit_made_after_the_check_is_checked_before_it_reaches_the_project(
    harness: Harness, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    phrases = tmp_path / "phrases.txt"
    phrases.write_text("Acme Rocket\n", encoding="utf-8")
    vcs = harness.service.host.vcs
    fetcher = BranchFetcher(
        repositories=session_repositories(harness.db),
        host=harness.service.host,
        environment={ENV_VAR: str(phrases)},
    )
    harness.finish()
    check = vcs.added_by_branch

    def commit_after_the_check(repo: Path, clone: Path, branch: str) -> object:
        checked = check(repo, clone, branch)
        monkeypatch.setattr(vcs, "added_by_branch", check)
        git(harness.workspace, "commit", "--allow-empty", "-m", "Acme Rocket")
        return checked

    monkeypatch.setattr(vcs, "added_by_branch", commit_after_the_check)

    fetcher.tick()
    assert harness.branch_heads() == []
    assert harness.stored().branch_fetch is None

    fetcher.tick()
    assert harness.branch_heads() == []
    refused = harness.stored().branch_fetch
    assert refused is not None and refused.kind == "forbidden_mention"
