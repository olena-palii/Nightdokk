from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest

from nightdokk.adapters.git import Git
from nightdokk.adapters.project_copies import GitProjectCopies
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.pull_requests import (
    BaseCopy,
    CopyPort,
    IsStopped,
    ProjectCopy,
    PushPort,
    RemoteError,
    RemoteProblem,
)
from support import GIT
from test_git_push import commit, git

type RemoteGit = tuple[PushPort, CopyPort]


@pytest.fixture
def copy(tmp_path: Path) -> ProjectCopy:
    github, writer = tmp_path / "github.git", tmp_path / "writer"
    git(tmp_path, "init", "--quiet", "--bare", "--initial-branch=main", str(github))
    git(tmp_path, "init", "--quiet", "--initial-branch=main", str(writer))
    (writer / "package.json").write_text("{}")
    git(writer, "add", ".")
    commit(writer, "feat: begin")
    git(writer, "push", "--quiet", str(github), "main")
    return ProjectCopy(tmp_path / "projects" / str(uuid4()), str(github), "main")


def _publish(copy: ProjectCopy, subject: str) -> str:
    writer = copy.folder.parents[1] / "writer"
    newest = commit(writer, subject)
    git(writer, "push", "--quiet", copy.url, "main")
    return newest


def _refresh(remote_git: RemoteGit, copy: ProjectCopy) -> None:
    remote_git[1].refresh(copy, lambda: False)


def test_a_run_starts_from_the_newest_project_on_github(
    copy: ProjectCopy, tmp_path: Path, remote_git: RemoteGit
) -> None:
    _refresh(remote_git, copy)
    assert (copy.folder / "package.json").is_file()
    newest = _publish(copy, "feat: more")
    _refresh(remote_git, copy)
    clone = tmp_path / "clone"
    GitVcsAdapter(Path(GIT)).create_isolated_clone(copy.folder, "nightdokk/one", clone)

    assert git(clone, "rev-parse", "HEAD") == newest
    assert git(clone, "branch", "--show-current") == "nightdokk/one"
    assert git(clone, "rev-parse", "origin/main") == newest


def test_a_copy_that_was_left_half_made_or_changed_is_repaired(
    copy: ProjectCopy, remote_git: RemoteGit
) -> None:
    git(copy.folder.parents[1], "init", "--quiet", str(copy.folder))
    (copy.folder / "package.json").write_text("left over")

    _refresh(remote_git, copy)

    assert (copy.folder / "package.json").read_text() == "{}"


@pytest.mark.parametrize("left", ["index", "HEAD", "config", "refs/heads/main"])
def test_a_lock_of_a_git_that_was_killed_does_not_stop_the_project(
    copy: ProjectCopy, left: str, remote_git: RemoteGit
) -> None:
    _refresh(remote_git, copy)
    (copy.folder / ".git" / f"{left}.lock").touch()
    newest = _publish(copy, "feat: more")

    _refresh(remote_git, copy)

    assert git(copy.folder, "rev-parse", "HEAD") == newest


def test_a_slow_project_does_not_hold_another_one_up(
    copy: ProjectCopy, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    other = replace(copy, folder=tmp_path / "projects" / str(uuid4()))
    copies = GitProjectCopies(Path(GIT))
    both, run = Barrier(2, timeout=10), Git.run_on_github

    def together(git_: Git, args: list[str], folder: Path, is_stopped: IsStopped) -> str:
        if args[0] == "fetch":
            both.wait()
        return run(git_, args, folder, is_stopped)

    def refresh(each: ProjectCopy) -> None:
        copies.refresh(each, lambda: False)

    monkeypatch.setattr(Git, "run_on_github", together)
    with ThreadPoolExecutor() as pool:
        list(pool.map(refresh, [copy, other]))

    assert (other.folder / "package.json").is_file()


def test_the_branches_of_runs_survive_a_refresh_and_own_work_is_told_apart(
    copy: ProjectCopy, remote_git: RemoteGit
) -> None:
    _refresh(remote_git, copy)
    main = git(copy.folder, "rev-parse", "HEAD")
    work = commit(copy.folder, "fix: one")
    git(copy.folder, "branch", "nightdokk/one", work)
    _publish(copy, "feat: more")
    _refresh(remote_git, copy)

    assert git(copy.folder, "rev-parse", "nightdokk/one") == work
    assert remote_git[0].has_work(copy.folder, work, "main")
    assert not remote_git[0].has_work(copy.folder, main, "main")


def test_a_missing_repository_is_told_as_a_remote_problem(
    copy: ProjectCopy, remote_git: RemoteGit
) -> None:
    nowhere = ProjectCopy(copy.folder, f"{copy.url}-gone", "main")

    with pytest.raises(RemoteError) as missing:
        _refresh(remote_git, nowhere)

    assert missing.value.problem == RemoteProblem.UNREACHABLE


def test_the_file_with_the_newest_base_has_only_what_the_work_lacks(
    copy: ProjectCopy, tmp_path: Path, remote_git: RemoteGit
) -> None:
    _refresh(remote_git, copy)
    known = git(copy.folder, "rev-parse", "HEAD")
    target = tmp_path / "artifacts" / str(uuid4()) / "newest-base.bundle"
    target.parent.mkdir(parents=True)
    base = BaseCopy(copy.folder, copy.base, known)

    assert not remote_git[1].newest_base(base, target)
    assert not target.exists()
    newest = _publish(copy, "feat: more")
    _refresh(remote_git, copy)
    assert remote_git[1].newest_base(base, target)

    assert git(copy.folder, "bundle", "list-heads", str(target)).split()[0] == newest
    needed = git(copy.folder, "bundle", "verify", str(target))
    assert known in needed
    assert [path.name for path in target.parent.iterdir()] == [target.name]
