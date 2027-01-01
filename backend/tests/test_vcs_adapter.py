import os
import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path
from uuid import uuid4

import pytest

from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.ports import FetchedBranch, OffBranchError, VcsError

_GIT_BIN = shutil.which("git")
assert _GIT_BIN is not None
GIT: str = _GIT_BIN


def _git(cwd: Path, *args: str) -> str:
    result = subprocess.run(
        [GIT, *args],
        cwd=cwd,
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout.strip()


@pytest.fixture
def isolated_git_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    empty_global_config = tmp_path / ".gitconfig"
    empty_global_config.write_text("", encoding="utf-8")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(empty_global_config))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    monkeypatch.setenv("GIT_AUTHOR_NAME", "Nightdokk Test")
    monkeypatch.setenv("GIT_AUTHOR_EMAIL", "test@nightdokk.local")
    monkeypatch.setenv("GIT_COMMITTER_NAME", "Nightdokk Test")
    monkeypatch.setenv("GIT_COMMITTER_EMAIL", "test@nightdokk.local")


def _init_repo_with_commit(repo_path: Path) -> str:
    repo_path.mkdir(parents=True, exist_ok=True)
    _git(repo_path, "init", "-b", "main")
    (repo_path / "README.md").write_text("# Nightdokk test repo\n", encoding="utf-8")
    _git(repo_path, "add", "README.md")
    _git(repo_path, "commit", "-m", "initial commit")
    return _git(repo_path, "rev-parse", "HEAD")


def test_list_worktrees_discovers_main_feature_detached_and_root_clones(
    tmp_path: Path, isolated_git_env: None
) -> None:
    repo = tmp_path / "host-repo"
    head_sha = _init_repo_with_commit(repo)

    wts_root = tmp_path / "wts"
    wts_root.mkdir()
    feature_wt = wts_root / "feature"
    _git(repo, "worktree", "add", str(feature_wt), "-b", "feature")

    detached_wt = tmp_path / "detached-wt"
    _git(repo, "worktree", "add", "--detach", str(detached_wt))

    adapter = GitVcsAdapter(Path(GIT))

    listed = adapter.list_worktrees(repo, None)
    by_path = {wt.path: wt for wt in listed}
    assert by_path[repo.resolve()].branch == "main"
    assert by_path[repo.resolve()].head_sha == head_sha
    assert by_path[feature_wt.resolve()].branch == "feature"
    assert by_path[detached_wt.resolve()].branch is None

    extra_clone, detached_clone = wts_root / "extra-clone", wts_root / "z-detached-clone"
    for clone in (extra_clone, detached_clone):
        _git(tmp_path, "clone", "--local", str(repo), str(clone))
    _git(extra_clone, "checkout", "-b", "extra")
    _git(extra_clone, "commit", "--allow-empty", "-m", "extra commit")
    extra_sha = _git(extra_clone, "rev-parse", "HEAD")
    _git(detached_clone, "checkout", "--detach")

    with_root = adapter.list_worktrees(repo, wts_root)
    assert with_root[: len(listed)] == listed
    assert [(wt.path, wt.branch, wt.head_sha) for wt in with_root[len(listed) :]] == [
        (extra_clone.resolve(), "extra", extra_sha),
        (detached_clone.resolve(), None, head_sha),
    ]


@pytest.mark.parametrize("space", ["\u00a0", "\u3000"])
def test_list_worktrees_reads_a_clone_whose_branch_name_has_a_unicode_space(
    tmp_path: Path, isolated_git_env: None, space: str
) -> None:
    repo, clone = tmp_path / "repo", tmp_path / "root" / "clone"
    head_sha = _init_repo_with_commit(repo)
    _git(tmp_path, "clone", "--local", str(repo), str(clone))
    _git(clone, "checkout", "-b", f"new{space}idea")

    listed = GitVcsAdapter(Path(GIT)).list_worktrees(repo, clone.parent)

    assert (listed[-1].path, listed[-1].branch, listed[-1].head_sha) == (
        clone.resolve(),
        f"new{space}idea",
        head_sha,
    )


def test_worktree_statuses_add_uncommitted_changes_to_the_list(
    tmp_path: Path, isolated_git_env: None
) -> None:
    repo, root = tmp_path / "repo", tmp_path / "root"
    _init_repo_with_commit(repo)
    _git(repo, "worktree", "add", str(root / "clean"), "-b", "clean")
    _git(repo, "worktree", "add", str(root / "dirty"), "-b", "dirty")
    _git(tmp_path, "clone", "--local", str(repo), str(root / "dirty-clone"))
    for folder in ("dirty", "dirty-clone"):
        (root / folder / "untracked.txt").write_text("dirty\n", encoding="utf-8")

    statuses = GitVcsAdapter(Path(GIT)).worktree_statuses(repo, root)

    assert [(status.path, status.branch, status.is_dirty) for status in statuses] == [
        (repo.resolve(), "main", False),
        ((root / "clean").resolve(), "clean", False),
        ((root / "dirty").resolve(), "dirty", True),
        ((root / "dirty-clone").resolve(), "main", True),
    ]


@pytest.mark.parametrize("locked", [False, True])
def test_list_worktrees_leaves_out_a_worktree_whose_folder_was_deleted(
    tmp_path: Path, isolated_git_env: None, locked: bool
) -> None:
    repo = tmp_path / "repo"
    _init_repo_with_commit(repo)
    deleted, kept = tmp_path / "a-deleted", tmp_path / "b-kept"
    _git(repo, "worktree", "add", str(deleted), "-b", "deleted")
    _git(repo, "worktree", "add", str(kept), "-b", "kept")
    if locked:
        _git(repo, "worktree", "lock", str(deleted))
    shutil.rmtree(deleted)

    listed = GitVcsAdapter(Path(GIT)).list_worktrees(repo, None)

    assert [(tree.path, tree.branch) for tree in listed] == [
        (repo.resolve(), "main"),
        (kept.resolve(), "kept"),
    ]


@pytest.mark.parametrize("closed", ["root/tree", "root"])
def test_only_worktree_statuses_need_access_to_every_worktree(
    tmp_path: Path, isolated_git_env: None, closed: str
) -> None:
    repo, tree = tmp_path / "repo", tmp_path / "root" / "tree"
    _init_repo_with_commit(repo)
    _git(repo, "worktree", "add", str(tree), "-b", "tree")
    worktrees_root = tree.parent if closed == "root/tree" else None
    adapter = GitVcsAdapter(Path(GIT))
    (tmp_path / closed).chmod(0)

    try:
        if os.access(tree, os.R_OK):
            pytest.skip("this process can enter a folder without permissions")
        listed = adapter.list_worktrees(repo, worktrees_root)
        with pytest.raises(VcsError, match="Permission denied"):
            adapter.worktree_statuses(repo, worktrees_root)
    finally:
        (tmp_path / closed).chmod(0o700)

    assert [(worktree.path, worktree.branch) for worktree in listed] == [
        (repo.resolve(), "main"),
        (tree.resolve(), "tree"),
    ]


def test_list_worktrees_rejects_non_repo_and_missing_root(
    tmp_path: Path, isolated_git_env: None
) -> None:
    non_repo = tmp_path / "plain-dir"
    non_repo.mkdir()
    adapter = GitVcsAdapter(Path(GIT))

    with pytest.raises(VcsError):
        adapter.list_worktrees(non_repo, None)

    repo = tmp_path / "repo"
    _init_repo_with_commit(repo)
    with pytest.raises(VcsError):
        adapter.list_worktrees(repo, tmp_path / "missing-root")


def test_isolated_clone_blocks_push_fetches_commits_and_removes_safely(
    tmp_path: Path, isolated_git_env: None
) -> None:
    host_repo = tmp_path / "host-repo"
    commit = _init_repo_with_commit(host_repo)

    adapter = GitVcsAdapter(Path(GIT))
    branch = f"nightdokk/{uuid4()}"
    clone_dir = tmp_path / "sessions" / "s1" / "workspace"

    adapter.create_isolated_clone(host_repo, branch, clone_dir)

    object_path = Path(".git", "objects", commit[:2], commit[2:])
    assert not (host_repo / object_path).samefile(clone_dir / object_path)
    assert _git(clone_dir, "rev-parse", "--abbrev-ref", "HEAD") == branch
    assert _git(clone_dir, "config", "--get", "remote.origin.pushurl") == "DISABLED"

    push_result = subprocess.run(
        [GIT, "push", "origin", branch],
        cwd=clone_dir,
        capture_output=True,
        text=True,
        check=False,
    )
    assert push_result.returncode != 0

    with pytest.raises(VcsError):
        adapter.create_isolated_clone(host_repo, branch, clone_dir)

    (clone_dir / "feature.txt").write_text("from isolated clone\n", encoding="utf-8")
    _git(clone_dir, "add", "feature.txt")
    _git(clone_dir, "commit", "-m", "work in clone")
    clone_head = _git(clone_dir, "rev-parse", "HEAD")

    assert adapter.fetch_branch(host_repo, clone_dir, branch) == FetchedBranch(True, clone_head)
    assert _git(host_repo, "rev-parse", branch) == clone_head
    assert adapter.fetch_branch(host_repo, clone_dir, branch) == FetchedBranch(False, clone_head)

    _git(clone_dir, "reset", "--hard", "HEAD~1")
    moved_back = _git(clone_dir, "rev-parse", "HEAD")
    assert adapter.fetch_branch(host_repo, clone_dir, branch) == FetchedBranch(False, moved_back)
    assert _git(host_repo, "rev-parse", branch) == clone_head

    with pytest.raises(VcsError):
        adapter.remove_workspace(host_repo)
    assert host_repo.exists()

    adapter.remove_workspace(clone_dir)
    assert not clone_dir.exists()


def _clone_with_commit(tmp_path: Path, adapter: GitVcsAdapter) -> tuple[Path, Path, str]:
    repo, clone, branch = tmp_path / "host-repo", tmp_path / "workspace", f"nightdokk/{uuid4()}"
    _init_repo_with_commit(repo)
    adapter.create_isolated_clone(repo, branch, clone)
    _git(clone, "commit", "--allow-empty", "-m", "agent work")
    return repo, clone, branch


def test_fetch_leaves_user_checkout_and_other_refs_untouched(
    tmp_path: Path, isolated_git_env: None
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    _git(clone, "tag", "agent-tag")
    (repo / "README.md").write_text("staged\n", encoding="utf-8")
    _git(repo, "add", "README.md")
    (repo / "README.md").write_text("unstaged\n", encoding="utf-8")
    (repo / "untracked.txt").write_text("mine\n", encoding="utf-8")
    before = (_git(repo, "rev-parse", "HEAD"), _git(repo, "status", "--porcelain"))

    assert adapter.fetch_branch(repo, clone, branch).changed is True

    assert (_git(repo, "rev-parse", "HEAD"), _git(repo, "status", "--porcelain")) == before
    assert _git(repo, "symbolic-ref", "HEAD") == "refs/heads/main"
    assert (repo / "README.md").read_text(encoding="utf-8") == "unstaged\n"
    refs = _git(repo, "for-each-ref", "--format=%(refname)").splitlines()
    assert refs == ["refs/heads/main", f"refs/heads/{branch}"]
    assert not (repo / ".git" / "FETCH_HEAD").exists()


def test_fetch_without_new_commits_creates_no_branch(
    tmp_path: Path, isolated_git_env: None
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = tmp_path / "repo", tmp_path / "workspace", f"nightdokk/{uuid4()}"
    _init_repo_with_commit(repo)
    adapter.create_isolated_clone(repo, branch, clone)
    assert adapter.fetch_branch(repo, clone, branch).changed is False
    assert _git(repo, "branch", "--list", branch) == ""


def test_fetch_never_overwrites_a_diverged_branch(tmp_path: Path, isolated_git_env: None) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    _git(repo, "checkout", "-b", branch)
    _git(repo, "commit", "--allow-empty", "-m", "user work")
    _git(repo, "checkout", "main")
    user_head = _git(repo, "rev-parse", branch)
    with pytest.raises(VcsError, match="non-fast-forward"):
        adapter.fetch_branch(repo, clone, branch)
    assert _git(repo, "rev-parse", branch) == user_head


@pytest.mark.parametrize(
    ("checkout", "ref"), [(("-b", "feature"), "refs/heads/feature"), (("--detach",), "HEAD")]
)
def test_fetch_reports_commits_outside_the_session_branch(
    tmp_path: Path, isolated_git_env: None, checkout: tuple[str, ...], ref: str
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    session_head = _git(clone, "rev-parse", branch)
    _git(clone, "checkout", *checkout)
    _git(clone, "commit", "--allow-empty", "-m", "stray work")
    stray = _git(clone, "rev-parse", "HEAD")
    with pytest.raises(OffBranchError, match=f"Commit {stray} .*{ref}"):
        adapter.fetch_branch(repo, clone, branch)
    assert _git(repo, "rev-parse", branch) == session_head

    _git(repo, "fetch", str(clone), "HEAD:refs/heads/rescued")
    assert adapter.fetch_branch(repo, clone, branch).changed is False


def _amend(clone: Path) -> None:
    _git(clone, "commit", "--amend", "--allow-empty", "-m", "rewritten")


def _rebase(clone: Path) -> None:
    _git(clone, "commit", "--allow-empty", "-m", "second")
    _git(clone, "reset", "--soft", "HEAD~2")
    _git(clone, "commit", "--allow-empty", "-m", "squashed")


def _amend_and_keep_a_copy(clone: Path) -> None:
    _amend(clone)
    _git(clone, "branch", "copy")
    _git(clone, "commit", "--allow-empty", "-m", "more")


@pytest.mark.parametrize("rewrite", [_amend, _rebase, _amend_and_keep_a_copy])
def test_a_rewritten_commit_is_named_and_a_merge_of_it_is_fetched(
    tmp_path: Path, isolated_git_env: None, rewrite: Callable[[Path], None]
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    handed_over = adapter.fetch_branch(repo, clone, branch).head
    rewrite(clone)
    rewritten = _git(clone, "rev-parse", "HEAD")

    with pytest.raises(OffBranchError) as error:
        adapter.fetch_branch(repo, clone, branch)

    assert str(error.value) == (
        f"- Commit {handed_over} was handed over before and is not on {branch}."
    )
    assert _git(repo, "rev-parse", branch) == handed_over

    _git(clone, "merge", "-s", "ours", "-m", "join", handed_over)
    fetched = adapter.fetch_branch(repo, clone, branch)
    assert _git(repo, "rev-parse", branch) == fetched.head
    kept = _git(repo, "rev-list", branch).splitlines()
    assert handed_over in kept and rewritten in kept


def test_a_missing_session_branch_is_reported_with_the_work_and_without_a_commit_to_start_from(
    tmp_path: Path, isolated_git_env: None
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    handed_over = adapter.fetch_branch(repo, clone, branch).head
    _git(clone, "commit", "--allow-empty", "-m", "more")
    work = _git(clone, "rev-parse", "HEAD")
    _git(clone, "branch", "-m", "feature")
    _git(clone, "checkout", "-q", "main")
    refs = _git(clone, "show-ref")

    for ask in (adapter.fetch_branch, adapter.added_by_branch):
        with pytest.raises(OffBranchError) as error:
            ask(repo, clone, branch)
        assert str(error.value).splitlines() == [
            f"- The branch {branch} does not exist any more.",
            f"- Commit {handed_over} was handed over before and is not on {branch}.",
            f"- Commit {work} (refs/heads/feature) is not on {branch}.",
        ]
    assert _git(clone, "show-ref") == refs
    assert _git(repo, "rev-parse", branch) == handed_over

    _git(clone, "checkout", "-b", branch, work)
    assert adapter.fetch_branch(repo, clone, branch).head == work


@pytest.mark.parametrize("linked", [False, True])
def test_a_rewrite_fails_with_the_reason_of_git_while_you_have_the_branch_checked_out(
    tmp_path: Path, isolated_git_env: None, linked: bool
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    handed_over = adapter.fetch_branch(repo, clone, branch).head
    place = ["worktree", "add", str(tmp_path / "linked")] if linked else ["checkout"]
    _git(repo, *place, branch)
    _amend(clone)

    with pytest.raises(VcsError, match="refusing to fetch into branch"):
        adapter.fetch_branch(repo, clone, branch)
    assert _git(repo, "rev-parse", branch) == handed_over


def _commit_file(clone: Path, name: str) -> str:
    (clone / name).write_text(name, encoding="utf-8")
    _git(clone, "add", name)
    _git(clone, "commit", "-m", name)
    return _git(clone, "rev-parse", "HEAD")


def _rewritten(clone: Path, branch: str) -> None:
    _git(clone, "commit", "--amend", "--allow-empty", "-m", "rewritten")


def _on_own_branch(clone: Path, branch: str) -> None:
    _git(clone, "checkout", "-b", "feature")


def _renamed(clone: Path, branch: str) -> None:
    _git(clone, "branch", "-m", "feature")


def _only_added_to(clone: Path, branch: str) -> None:
    pass


@pytest.mark.parametrize("lost", ["HEAD~2", "HEAD~2^{tree}", "HEAD~2:first.txt"])
@pytest.mark.parametrize("leave", [_only_added_to, _rewritten, _on_own_branch, _renamed])
def test_a_clone_with_a_missing_object_is_damaged_and_not_off_the_branch(
    tmp_path: Path, isolated_git_env: None, leave: Callable[[Path, str], None], lost: str
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    handed_over = adapter.fetch_branch(repo, clone, branch).head
    leave(clone, branch)
    for name in ("first.txt", "second.txt", "third.txt"):
        _commit_file(clone, name)
    missing = _git(clone, "rev-parse", lost)
    (clone / ".git" / "objects" / missing[:2] / missing[2:]).unlink()

    with pytest.raises(VcsError):
        adapter.fetch_branch(repo, clone, branch)
    assert _git(repo, "rev-parse", branch) == handed_over


@pytest.mark.parametrize("lost", ["HEAD^{tree}", "HEAD:handed.txt"])
@pytest.mark.parametrize("leave", [_rewritten, _on_own_branch, _renamed])
def test_an_object_that_only_the_project_still_has_counts_as_missing(
    tmp_path: Path, isolated_git_env: None, leave: Callable[[Path, str], None], lost: str
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    _commit_file(clone, "handed.txt")
    handed_over = adapter.fetch_branch(repo, clone, branch).head
    missing = _git(clone, "rev-parse", lost)
    leave(clone, branch)
    _git(clone, "commit", "--allow-empty", "-m", "more")
    (clone / ".git" / "objects" / missing[:2] / missing[2:]).unlink()

    with pytest.raises(VcsError):
        adapter.fetch_branch(repo, clone, branch)
    assert _git(repo, "rev-parse", branch) == handed_over


@pytest.mark.parametrize("leave", [_rewritten, _on_own_branch, _renamed])
def test_your_commit_on_the_session_branch_fails_the_fetch_however_the_agent_left_it(
    tmp_path: Path, isolated_git_env: None, leave: Callable[[Path, str], None]
) -> None:
    adapter = GitVcsAdapter(Path(GIT))
    repo, clone, branch = _clone_with_commit(tmp_path, adapter)
    adapter.fetch_branch(repo, clone, branch)
    _git(repo, "checkout", branch)
    _git(repo, "commit", "--allow-empty", "-m", "yours")
    yours = _git(repo, "rev-parse", "HEAD")
    _git(repo, "checkout", "main")
    leave(clone, branch)
    _git(clone, "commit", "--allow-empty", "-m", "more")

    with pytest.raises(VcsError):
        adapter.fetch_branch(repo, clone, branch)
    assert _git(repo, "rev-parse", branch) == yours


def test_added_by_branch_lists_only_what_the_target_does_not_have(
    tmp_path: Path, isolated_git_env: None
) -> None:
    host_repo = tmp_path / "host"
    _init_repo_with_commit(host_repo)
    adapter = GitVcsAdapter(Path(GIT))
    branch = f"nightdokk/{uuid4()}"
    clone_dir = tmp_path / "clone"
    adapter.create_isolated_clone(host_repo, branch, clone_dir)
    (host_repo / "later.txt").write_text("made after the clone\n", encoding="utf-8")
    _git(host_repo, "add", "later.txt")
    _git(host_repo, "commit", "-m", "later on main")
    (clone_dir / "ä new.txt").write_text("one\ntwo\n", encoding="utf-8")
    _git(clone_dir, "add", ".")
    _git(clone_dir, "commit", "-m", "subject\n\nbody line")

    added = adapter.added_by_branch(host_repo, clone_dir, branch).texts

    places = [(item.where.split(" (commit")[0], item.text) for item in added]
    assert any(text == "subject\n\nbody line" for _, text in places)
    assert ("the name of ä new.txt", "ä new.txt") in places
    assert ("ä new.txt:2", "two") in places
    assert not any("README" in text or "initial" in text or "later" in text for _, text in places)

    assert _git(host_repo, "branch", "--list", branch) == ""
    assert _git(host_repo, "for-each-ref", "--format=%(refname)") == "refs/heads/main"
    adapter.fetch_branch(host_repo, clone_dir, branch)
    assert adapter.added_by_branch(host_repo, clone_dir, branch).texts == ()


def test_a_commit_made_during_the_fetch_stays_out_of_the_project(
    tmp_path: Path, isolated_git_env: None
) -> None:
    repo, clone, branch = _clone_with_commit(tmp_path, GitVcsAdapter(Path(GIT)))
    checked = _git(clone, "rev-parse", branch)

    class CommitsDuringFetch(GitVcsAdapter):
        def _run(self, args: list[str], cwd: Path) -> str:
            if args[0] == "fetch":
                _git(clone, "commit", "--allow-empty", "-m", "late work")
            return super()._run(args, cwd)

    fetched = CommitsDuringFetch(Path(GIT)).fetch_branch(repo, clone, branch)

    assert fetched == FetchedBranch(True, checked)
    assert _git(repo, "rev-parse", branch) == checked
