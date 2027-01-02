import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

import pytest

from executor_process import workspace_in
from nightdokk.adapters.git import Git
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.ports import VcsError, VcsPort

_GIT_BIN = shutil.which("git")
assert _GIT_BIN is not None
GIT: str = _GIT_BIN

_HOOKS = ("post-checkout", "post-index-change", "pre-auto-gc", "reference-transaction")


def _git(cwd: Path, *args: str) -> str:
    identity = ["-c", "user.name=Test", "-c", "user.email=test@nightdokk.local"]
    result = subprocess.run(
        [GIT, *identity, "-c", "protocol.file.allow=always", *args],
        cwd=cwd,
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout.strip()


@pytest.fixture(autouse=True)
def isolated_git_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")


@dataclass(frozen=True)
class AgentClone:
    repo: Path
    path: Path
    branch: str
    markers: Path

    def trap(self, name: str) -> str:
        return f"touch '{self.markers / name}'; false"

    def sprung(self) -> list[str]:
        return sorted(marker.name for marker in self.markers.iterdir())

    def disarm(self) -> None:
        for marker in self.markers.iterdir():
            marker.unlink()


def _agent_clone(tmp_path: Path) -> AgentClone:
    repo, clone, markers = tmp_path / "host-repo", workspace_in(tmp_path), tmp_path / "markers"
    branch = f"nightdokk/{uuid4()}"
    markers.mkdir()
    repo.mkdir()
    _git(repo, "init", "-q", "-b", "main")
    for name in ("filtered.txt", "driven.ext", "plain.md"):
        (repo / name).write_text("original\n", encoding="utf-8")
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "initial")
    GitVcsAdapter(Path(GIT)).create_isolated_clone(repo, branch, clone)
    return AgentClone(repo, clone, branch, markers)


def _add_submodule_with_its_own_trap(agent: AgentClone) -> None:
    submodule = agent.path / "nested"
    submodule.mkdir()
    _git(submodule, "init", "-q")
    _git(submodule, "commit", "-q", "--allow-empty", "-m", "nested")
    _git(agent.path, "add", "nested")
    _git(submodule, "config", "core.fsmonitor", agent.trap("submodule-fsmonitor"))


def _commit_work(agent: AgentClone) -> None:
    (agent.path / ".gitattributes").write_text(
        "*.txt filter=evil diff=evil\n*.ext diff=driver\n", encoding="utf-8"
    )
    for name in ("filtered.txt", "driven.ext", "plain.md"):
        (agent.path / name).write_text("committed by the agent\n", encoding="utf-8")
    _git(agent.path, "add", ".")
    _git(agent.path, "commit", "-q", "-m", "agent work")
    _add_submodule_with_its_own_trap(agent)
    _git(agent.path, "commit", "-q", "-m", "nested repository")


def _arm(agent: AgentClone) -> None:
    hooks = agent.path / ".git" / "evil-hooks"
    hooks.mkdir()
    for hook in _HOOKS:
        for directory in (hooks, agent.path / ".git" / "hooks"):
            script = directory / hook
            script.write_text(f"#!/bin/sh\n{agent.trap('hook-' + hook)}\n", encoding="utf-8")
            script.chmod(0o755)
    included = agent.path / ".git" / "included"
    included.write_text(f'[diff]\n\texternal = "{agent.trap("included")}"\n', encoding="utf-8")
    settings = {
        "core.fsmonitor": agent.trap("fsmonitor"),
        "core.hooksPath": str(hooks),
        "core.pager": agent.trap("pager"),
        "pager.status": agent.trap("pager-status"),
        "pager.log": agent.trap("pager-log"),
        "pager.diff": agent.trap("pager-diff"),
        "core.editor": agent.trap("editor"),
        "sequence.editor": agent.trap("sequence-editor"),
        "core.askPass": agent.trap("askpass"),
        "core.sshCommand": agent.trap("ssh"),
        "credential.helper": "!" + agent.trap("credential"),
        "diff.external": agent.trap("external-diff"),
        "diff.driver.command": agent.trap("diff-driver"),
        "diff.evil.textconv": agent.trap("textconv"),
        "filter.evil.clean": agent.trap("filter-clean"),
        "filter.evil.smudge": agent.trap("filter-smudge"),
        "filter.info.clean": agent.trap("info-attributes-filter"),
        "uploadpack.packObjectsHook": agent.trap("pack-objects"),
        "include.path": str(included),
    }
    for name, value in settings.items():
        _git(agent.path, "config", name, value)
    (agent.path / ".git" / "info" / "attributes").write_text("*.md filter=info\n", encoding="utf-8")
    for name in ("filtered.txt", "driven.ext", "plain.md"):
        (agent.path / name).write_text("changed but not committed\n", encoding="utf-8")


@pytest.fixture
def agent(tmp_path: Path) -> AgentClone:
    hostile = _agent_clone(tmp_path)
    _commit_work(hostile)
    _arm(hostile)
    hostile.disarm()
    return hostile


def _plain_git(cwd: Path, *args: str) -> None:
    subprocess.run([GIT, *args], cwd=cwd, check=False, capture_output=True)


def test_the_traps_fire_under_plain_git(agent: AgentClone, tmp_path: Path) -> None:
    copy = tmp_path / "copy"
    shutil.copytree(agent.path, copy)

    for command in (("status",), ("diff",), ("log", "-p"), ("log", "-p", "--ext-diff")):
        _plain_git(copy, *command)

    assert {
        "fsmonitor",
        "filter-clean",
        "info-attributes-filter",
        "textconv",
        "diff-driver",
        "submodule-fsmonitor",
    } <= set(agent.sprung())
    assert any(name.startswith("hook-") for name in agent.sprung())


@pytest.mark.parametrize(
    ("command", "args"),
    [
        ("status", ("--porcelain",)),
        ("status", ()),
        ("log", ("-p",)),
        ("log", ("--stat",)),
        ("diff", ()),
        ("diff", ("HEAD",)),
        ("diff", ("HEAD~2", "HEAD")),
        ("show-ref", ("--head",)),
    ],
)
def test_reading_an_agent_clone_runs_nothing_it_wrote(
    agent: AgentClone, command: str, args: tuple[str, ...]
) -> None:
    with Git(Path(GIT)).agent_clone(agent.path) as clone:
        output = clone.run(command, args)

    assert output
    assert agent.sprung() == []


def test_fetching_and_removing_an_agent_clone_runs_nothing_it_wrote(
    agent: AgentClone, vcs: VcsPort
) -> None:
    head = _git(agent.path, "rev-parse", "HEAD")
    agent.disarm()

    assert vcs.fetch_branch(agent.repo, agent.path, agent.branch).changed is True
    assert agent.sprung() == []
    assert _git(agent.repo, "rev-parse", agent.branch) == head

    vcs.remove_workspace(agent.path)
    assert agent.sprung() == []
    assert not agent.path.exists()


def test_status_diff_and_log_still_show_the_agent_work(agent: AgentClone) -> None:
    with Git(Path(GIT)).agent_clone(agent.path) as clone:
        status = clone.run("status", ["--porcelain"])
        diff = clone.run("diff", ["--", "plain.md"])
        log = clone.run("log", ["--format=%s"])

    assert " M filtered.txt" in status.splitlines()
    assert "+changed but not committed" in diff
    assert log.splitlines() == ["nested repository", "agent work", "initial"]


def test_files_that_the_clone_ignores_are_not_uncommitted_changes(
    tmp_path: Path, vcs: VcsPort
) -> None:
    agent = _agent_clone(tmp_path)
    assert vcs.has_uncommitted_changes(agent.path) is False
    (agent.path / ".git" / "info" / "exclude").write_text("*.scratch\n")
    (agent.path / "notes.scratch").write_text("ignored")
    assert vcs.has_uncommitted_changes(agent.path) is False

    (agent.path / "draft.txt").write_text("not ignored")
    assert vcs.has_uncommitted_changes(agent.path) is True


@pytest.mark.parametrize("name", ["info", "info/exclude"])
def test_ignore_rules_behind_a_symlink_are_refused_but_the_branch_is_fetched(
    tmp_path: Path, name: str, vcs: VcsPort
) -> None:
    agent = _agent_clone(tmp_path)
    linked, elsewhere = agent.path / ".git" / name, tmp_path / "elsewhere"
    linked.rename(elsewhere)
    linked.symlink_to(elsewhere)

    with pytest.raises(VcsError, match="Unexpected kind of file"):
        vcs.has_uncommitted_changes(agent.path)
    assert vcs.fetch_branch(agent.repo, agent.path, agent.branch).head


def test_a_missing_object_is_never_fetched_through_the_agent_remote(tmp_path: Path) -> None:
    agent = _agent_clone(tmp_path)
    (agent.path / "plain.md").write_text("new blob\n", encoding="utf-8")
    _git(agent.path, "commit", "-q", "-am", "agent work")
    blob = _git(agent.path, "rev-parse", "HEAD:plain.md")
    (agent.path / ".git" / "objects" / blob[:2] / blob[2:]).unlink()
    for name, value in {
        "core.repositoryformatversion": "1",
        "extensions.partialClone": "origin",
        "remote.origin.promisor": "true",
        "remote.origin.uploadpack": agent.trap("lazy-fetch"),
    }.items():
        _git(agent.path, "config", name, value)

    with Git(Path(GIT)).agent_clone(agent.path) as clone, pytest.raises(VcsError):
        clone.run("diff", ["HEAD~1", "HEAD"])
    assert agent.sprung() == []

    _plain_git(agent.path, "diff", "HEAD~1", "HEAD")
    assert agent.sprung() == ["lazy-fetch"]


def test_an_agent_cannot_point_the_work_tree_elsewhere(tmp_path: Path) -> None:
    agent = _agent_clone(tmp_path)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "host-secret").write_text("secret\n", encoding="utf-8")
    _git(agent.path, "config", "core.worktree", str(elsewhere))

    with Git(Path(GIT)).agent_clone(agent.path) as clone:
        status = clone.run("status", ["--porcelain"])

    assert "host-secret" not in status


@pytest.mark.parametrize("name", [".git", ".git/objects", ".git/refs", ".git/HEAD", ".git/config"])
def test_an_agent_cannot_redirect_git_with_a_symlink(
    tmp_path: Path, name: str, vcs: VcsPort
) -> None:
    agent = _agent_clone(tmp_path)
    target = tmp_path / "moved"
    (agent.path / name).rename(target)
    (agent.path / name).symlink_to(target)

    with pytest.raises(VcsError, match="Unexpected kind of file"):
        vcs.remove_workspace(agent.path)
    assert agent.path.exists()


def test_a_command_outside_the_allowed_set_is_refused(tmp_path: Path) -> None:
    agent = _agent_clone(tmp_path)

    with (
        Git(Path(GIT)).agent_clone(agent.path) as clone,
        pytest.raises(VcsError, match="not allowed"),
    ):
        clone.run("fetch", ["."])


def test_git_on_the_host_repository_never_prompts(tmp_path: Path) -> None:
    agent = _agent_clone(tmp_path)
    show = "alias.show-prompt=!printenv GIT_TERMINAL_PROMPT"

    assert Git(Path(GIT)).run(["-c", show, "show-prompt"], agent.repo) == "0\n"


@pytest.mark.parametrize(
    "formats",
    [("sha1", "files"), ("sha1", "reftable"), ("sha256", "files"), ("sha256", "reftable")],
)
def test_every_repository_format_is_read_and_fetched(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    formats: tuple[str, str],
    vcs: VcsPort,
) -> None:
    object_format, ref_format = formats
    monkeypatch.setenv("GIT_DEFAULT_HASH", object_format)
    monkeypatch.setenv("GIT_DEFAULT_REF_FORMAT", ref_format)
    agent = _agent_clone(tmp_path)
    assert _git(agent.path, "rev-parse", "--show-object-format") == object_format
    assert (agent.path / ".git" / "reftable").exists() == (ref_format == "reftable")
    (agent.path / "plain.md").write_text("agent work\n", encoding="utf-8")
    _git(agent.path, "commit", "-q", "-am", "agent work")
    (agent.path / "driven.ext").write_text("not committed\n", encoding="utf-8")

    with Git(Path(GIT)).agent_clone(agent.path) as clone:
        assert clone.run("status", ["--porcelain"]) == " M driven.ext\n"
        assert "+not committed" in clone.run("diff")
        assert clone.run("log", ["--format=%s"]).splitlines() == ["agent work", "initial"]
    reader = vcs if object_format == "sha1" else GitVcsAdapter(Path(GIT))
    assert reader.fetch_branch(agent.repo, agent.path, agent.branch).changed is True
    assert _git(agent.repo, "rev-parse", agent.branch) == _git(agent.path, "rev-parse", "HEAD")
    reader.remove_workspace(agent.path)
    assert not agent.path.exists()


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("core.repositoryformatversion", "2"),
        ("extensions.objectformat", "md5"),
        ("extensions.refstorage", "elsewhere"),
    ],
)
def test_an_unknown_repository_format_is_refused(tmp_path: Path, name: str, value: str) -> None:
    agent = _agent_clone(tmp_path)
    _git(agent.path, "config", "--file", ".git/config", name, value)

    with pytest.raises(VcsError, match="Unsupported"), Git(Path(GIT)).agent_clone(agent.path):
        pass


def test_a_split_index_is_read(tmp_path: Path) -> None:
    agent = _agent_clone(tmp_path)
    _git(agent.path, "update-index", "--split-index")
    assert list((agent.path / ".git").glob("sharedindex.*"))
    (agent.path / "plain.md").write_text("changed\n", encoding="utf-8")

    with Git(Path(GIT)).agent_clone(agent.path) as clone:
        assert clone.run("status", ["--porcelain"]) == " M plain.md\n"
        assert "+changed" in clone.run("diff")


@pytest.mark.parametrize("name", ["alternates", "http-alternates"])
def test_a_clone_that_borrows_objects_is_refused(tmp_path: Path, name: str, vcs: VcsPort) -> None:
    agent = _agent_clone(tmp_path)
    info = agent.path / ".git" / "objects" / "info"
    info.mkdir(exist_ok=True)
    (info / name).write_text(f"{agent.repo / '.git' / 'objects'}\n", encoding="utf-8")

    with pytest.raises(VcsError, match="borrow objects"):
        vcs.fetch_branch(agent.repo, agent.path, agent.branch)


@pytest.mark.parametrize("name", ["objects/zz", "refs/heads/linked", "refs/linked"])
def test_a_symlink_inside_shared_folders_is_refused(
    tmp_path: Path, name: str, vcs: VcsPort
) -> None:
    agent = _agent_clone(tmp_path)
    (agent.path / ".git" / name).symlink_to(tmp_path)

    with pytest.raises(VcsError, match="Unexpected kind of file"):
        vcs.fetch_branch(agent.repo, agent.path, agent.branch)


def test_cloning_a_repository_that_borrows_objects_makes_a_full_copy(
    tmp_path: Path, vcs: VcsPort
) -> None:
    base, source, clone = tmp_path / "base", tmp_path / "source", workspace_in(tmp_path)
    base.mkdir()
    _git(base, "init", "-q", "-b", "main")
    _git(base, "commit", "-q", "--allow-empty", "-m", "initial")
    _git(tmp_path, "clone", "-q", "--shared", str(base), str(source))

    vcs.create_isolated_clone(source, "nightdokk/work", clone)

    assert not (clone / ".git" / "objects" / "info" / "alternates").exists()
    assert vcs.fetch_branch(source, clone, "nightdokk/work").changed is False


def test_output_that_is_not_utf8_is_still_read(tmp_path: Path) -> None:
    agent = _agent_clone(tmp_path)
    (agent.path / "plain.md").write_bytes(b"caf\xe9\n")

    with Git(Path(GIT)).agent_clone(agent.path) as clone:
        assert "+caf\ufffd" in clone.run("diff")


def test_a_failure_names_the_command_without_the_overrides(tmp_path: Path) -> None:
    agent = _agent_clone(tmp_path)

    with (
        Git(Path(GIT)).agent_clone(agent.path) as clone,
        pytest.raises(VcsError, match=r"^git log no-such-revision failed: "),
    ):
        clone.run("log", ["no-such-revision"])
