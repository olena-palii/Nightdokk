import subprocess
from pathlib import Path

import pytest

from nightdokk.adapters.push import GitPush
from nightdokk.core.pull_requests import BranchPush, RemoteError, RemoteProblem
from support import GIT

BRANCH = "nightdokk/one"


def _git(folder: Path, *args: str) -> str:
    who = ["-c", "user.name=Ada", "-c", "user.email=ada@example.test"]
    done = subprocess.run(
        [GIT, *who, *args], cwd=folder, check=True, capture_output=True, text=True
    )
    return done.stdout.strip()


def _commit(folder: Path, subject: str) -> str:
    _git(folder, "commit", "--quiet", "--allow-empty", "-m", subject)
    return _git(folder, "rev-parse", "HEAD")


@pytest.fixture
def project(tmp_path: Path) -> tuple[Path, Path]:
    github, folder = tmp_path / "github.git", tmp_path / "project"
    _git(tmp_path, "init", "--quiet", "--bare", str(github))
    _git(tmp_path, "init", "--quiet", "--initial-branch=main", str(folder))
    _commit(folder, "feat: begin")
    _git(folder, "remote", "add", "origin", str(github))
    _git(folder, "push", "--quiet", "origin", "main")
    return github, folder


def _push(project: tuple[Path, Path], commit: str) -> bool:
    github, folder = project
    push = BranchPush(folder, str(github), BRANCH, commit)
    return GitPush(Path(GIT)).push(push, lambda: False)


def _pushed(github: Path) -> str:
    return _git(github, "rev-parse", f"refs/heads/{BRANCH}")


def test_a_commit_and_a_later_one_reach_the_branch_also_when_repeated(
    project: tuple[Path, Path],
) -> None:
    github, folder = project
    first = _commit(folder, "fix: one")

    assert _push(project, first)
    assert _push(project, first)
    assert _pushed(github) == first
    second = _commit(folder, "fix: two")
    assert _push(project, second)
    assert _pushed(github) == second


def test_a_commit_that_someone_else_pushed_is_never_replaced(
    project: tuple[Path, Path], tmp_path: Path
) -> None:
    github, folder = project
    assert _push(project, _commit(folder, "fix: one"))
    other = tmp_path / "other"
    _git(tmp_path, "clone", "--quiet", "--branch", BRANCH, str(github), str(other))
    foreign = _commit(other, "fix: by hand")
    _git(other, "push", "--quiet", "origin", BRANCH)

    assert not _push(project, _commit(folder, "fix: two"))
    assert _pushed(github) == foreign


def test_the_hooks_of_the_project_do_not_run(project: tuple[Path, Path]) -> None:
    github, folder = project
    hook = folder / ".git" / "hooks" / "pre-push"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text("#!/bin/sh\nexit 1\n")
    hook.chmod(0o755)
    commit = _commit(folder, "fix: one")

    assert _push(project, commit)
    assert _pushed(github) == commit


def test_a_refusal_of_the_server_is_told_apart_from_a_missing_server(
    project: tuple[Path, Path], tmp_path: Path
) -> None:
    github, folder = project
    commit = _commit(folder, "fix: one")
    hook = github / "hooks" / "pre-receive"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text("#!/bin/sh\necho not here >&2\nexit 1\n")
    hook.chmod(0o755)

    with pytest.raises(RemoteError, match="declined") as refused:
        _push(project, commit)
    with pytest.raises(RemoteError) as missing:
        _push((tmp_path / "nowhere.git", folder), commit)

    assert refused.value.problem == RemoteProblem.REFUSED
    assert "hint:" not in str(refused.value)
    assert missing.value.problem == RemoteProblem.UNREACHABLE


def test_only_the_subjects_that_github_does_not_have_are_listed(
    project: tuple[Path, Path],
) -> None:
    _, folder = project
    _commit(folder, "fix: one")
    last = _commit(folder, "docs: two")

    assert GitPush(Path(GIT)).new_subjects(folder, last) == ["fix: one", "docs: two"]


def test_a_replacement_in_the_project_does_not_make_a_foreign_commit_an_own_one(
    project: tuple[Path, Path], tmp_path: Path
) -> None:
    github, folder = project
    assert _push(project, _commit(folder, "fix: one"))
    other = tmp_path / "other"
    _git(tmp_path, "clone", "--quiet", "--branch", BRANCH, str(github), str(other))
    foreign = _commit(other, "fix: by hand")
    _git(other, "push", "--quiet", "origin", BRANCH)
    _git(folder, "fetch", "--quiet", "origin")
    newest = _commit(folder, "fix: two")
    _git(folder, "replace", "--graft", newest, foreign)

    assert not _push(project, newest)
    assert _pushed(github) == foreign


def test_a_fetch_after_the_push_keeps_the_subjects_and_a_signature_is_none(
    project: tuple[Path, Path],
) -> None:
    _, folder = project
    commit = _commit(folder, "fix: one")
    assert _push(project, commit)
    _git(folder, "fetch", "--quiet", "origin")
    assert _git(folder, "rev-parse", f"refs/remotes/origin/{BRANCH}") == commit
    _git(folder, "config", "log.showSignature", "true")

    assert GitPush(Path(GIT)).new_subjects(folder, commit) == ["fix: one"]
