import json
import subprocess
from pathlib import Path

import pytest

from demo.fakes import FakeExecutionNode
from nightdokk.adapters.manifests import manifest_names
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.app.workspaces import UnsafeWorkspaceError
from nightdokk.core.egress import EgressPolicy, egress_policy, registry_hosts, remote_host
from nightdokk.core.models import BlockedHost, NetworkBlockedPayload
from nightdokk.core.state_machine import SessionState
from support import GIT, Lifecycle, open_question


def _git(repo: Path, *arguments: str) -> None:
    subprocess.run([GIT, *arguments], cwd=repo, check=True, capture_output=True)


def test_registries_come_from_the_manifests_a_repository_has() -> None:
    assert registry_hosts(["README.md"]) == frozenset()
    assert registry_hosts(["package.json", "uv.lock"]) == {
        "registry.npmjs.org",
        "pypi.org",
        "files.pythonhosted.org",
    }


@pytest.mark.parametrize(
    ("url", "host"),
    [
        ("https://github.com/olena/nightdokk.git", "github.com"),
        ("https://token@GitLab.example.com:8443/group/repo", "gitlab.example.com"),
        ("git@github.com:olena/nightdokk.git", "github.com"),
        ("ssh://git@bitbucket.org/team/repo.git", "bitbucket.org"),
        ("/Users/me/repo", None),
        ("../sibling", None),
        ("file:///srv/repo.git", None),
    ],
)
def test_the_git_host_comes_from_the_remote(url: str, host: str | None) -> None:
    assert remote_host(url) == host


def test_a_policy_joins_the_provider_git_host_and_registries() -> None:
    policy = egress_policy(frozenset({"api.test"}), "git@github.com:a/b.git", ["go.mod"])
    assert policy.hosts == {"api.test", "github.com", "proxy.golang.org", "sum.golang.org"}
    assert egress_policy(frozenset({"api.test"}), None, []).hosts == {"api.test"}


@pytest.mark.parametrize(
    "url", ["git@my_gitlab:g/r.git", "https://[2001:db8::1]/r.git", "https://-bad.example/r"]
)
def test_a_remote_without_a_host_name_allows_no_git_host(url: str) -> None:
    assert remote_host(url) is None
    assert egress_policy(frozenset({"api.test"}), url, []).hosts == {"api.test"}


@pytest.mark.parametrize("host", ["invalid host", "under_score.test", "::1", ""])
def test_a_policy_refuses_anything_but_host_names(host: str) -> None:
    with pytest.raises(ValueError, match="Not host names"):
        EgressPolicy(frozenset({"api.test", host}))


def test_manifests_are_found_near_the_top_of_the_workspace(tmp_path: Path) -> None:
    for name in (
        "package.json",
        "packages/api/pyproject.toml",
        "node_modules/x/Cargo.toml",
        ".tools/go.mod",
        "a/b/c/Gemfile",
        "docs/notes.txt",
        "fake/Cargo.toml/inside.txt",
    ):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text("", encoding="utf-8")
    (tmp_path / "linked").symlink_to(tmp_path / "packages")
    assert manifest_names(tmp_path) == {"package.json", "pyproject.toml"}


def test_the_remote_is_read_only_when_there_is_an_origin(tmp_path: Path) -> None:
    _git(tmp_path, "init", "-b", "main")
    vcs = GitVcsAdapter(Path(GIT))
    assert vcs.remote_url(tmp_path) is None
    _git(tmp_path, "remote", "add", "origin", "https://github.com/a/b.git")
    assert vcs.remote_url(tmp_path) == "https://github.com/a/b.git"


def test_a_session_reaches_its_provider_git_host_and_registries(
    lifecycle: Lifecycle, tmp_path: Path
) -> None:
    service, session, execution, _, _ = lifecycle
    (tmp_path / "package.json").write_text("{}", encoding="utf-8")
    _git(tmp_path, "remote", "add", "origin", "git@github.com:a/b.git")
    service.start(session, "hello")
    expected = {"api.provider.test", "github.com", "registry.npmjs.org"}
    assert execution.launched[0].egress.hosts == expected


def test_manifests_the_agent_writes_in_its_clone_unlock_nothing(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    (execution.launched[0].workspace / "Cargo.toml").write_text("", encoding="utf-8")
    execution.lines = ["id\n", "wait\n"]
    assert service.consume_logs(session.id).state is SessionState.WAITING_INPUT
    service.reply(session.id, open_question(service, session.id), "go on")
    assert execution.launched[1].egress.hosts == {"api.provider.test"}


def test_blocked_hosts_are_reported_before_the_session_finishes(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.blocked = NetworkBlockedPayload(
        hosts=(BlockedHost(host="evil.example", count=3),), more_hosts=2
    )
    execution.lines = ["id\n", "done\n"]
    assert service.consume_logs(session.id).state is SessionState.COMPLETED
    events = service.events_after(session.id, 0)
    assert [event.kind for event in events][-2:] == ["network_blocked", "state_changed"]
    assert json.loads(events[-2].payload_json) == {
        "hosts": [{"host": "evil.example", "count": 3}],
        "more_hosts": 2,
    }
    assert execution.released == ["1"]


@pytest.mark.parametrize("fail", [False, True])
def test_the_state_is_stored_with_its_events_after_the_network_is_released(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, fail: bool
) -> None:
    service, session, execution, _, _ = lifecycle
    seen: list[SessionState] = []

    def release(container_id: str) -> NetworkBlockedPayload | None:
        seen.append(service.get_session(session.id).state)
        if fail:
            raise RuntimeError(f"the proxy of {container_id} is gone")
        return NetworkBlockedPayload(hosts=(BlockedHost(host="x.test", count=1),), more_hosts=0)

    monkeypatch.setattr(execution, "release_network", release)
    service.start(session, "hello")
    execution.lines = ["id\n", "done\n"]
    assert service.consume_logs(session.id).state is SessionState.COMPLETED
    assert seen == [SessionState.RUNNING]
    events = service.events_after(session.id, 0)
    assert json.loads(events[-1].payload_json) == {"state": "completed"}
    assert any(event.kind == "network_blocked" for event in events) is not fail


def _refuse_agent_hooks(_: FakeExecutionNode, provider: str, workspace: Path) -> str | None:
    hooks = workspace / ".agents" / "hooks.json"
    return f"agy would load {hooks.name}" if hooks.exists() else None


def test_a_start_from_an_unsafe_workspace_fails_with_the_reason(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    service, session, execution, _, _ = lifecycle
    monkeypatch.setattr(FakeExecutionNode, "workspace_problem", _refuse_agent_hooks)
    (tmp_path / ".agents").mkdir()
    (tmp_path / ".agents" / "hooks.json").write_text("{}", encoding="utf-8")
    _git(tmp_path, "add", ".agents/hooks.json")
    _git(tmp_path, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-m", "hooks")
    with pytest.raises(UnsafeWorkspaceError, match=r"agy would load hooks\.json"):
        service.start(session, "hello")
    failed = service.get_session(session.id)
    assert (failed.state, failed.error_message) == (
        SessionState.FAILED,
        "agy would load hooks.json",
    )
    assert execution.launched == []


def test_a_reply_after_the_agent_wrote_agy_config_is_refused(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    monkeypatch.setattr(FakeExecutionNode, "workspace_problem", _refuse_agent_hooks)
    service.start(session, "hello")
    workspace = execution.launched[0].workspace
    (workspace / ".agents").mkdir()
    (workspace / ".agents" / "hooks.json").write_text("{}", encoding="utf-8")
    execution.lines = ["id\n", "wait\n"]
    assert service.consume_logs(session.id).state is SessionState.WAITING_INPUT
    with pytest.raises(UnsafeWorkspaceError):
        service.reply(session.id, open_question(service, session.id), "go on")
    assert len(execution.launched) == 1
    assert service.get_session(session.id).state is SessionState.WAITING_INPUT


def test_the_same_answer_can_be_sent_again_after_the_resume_failed(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    monkeypatch.setattr(FakeExecutionNode, "workspace_problem", _refuse_agent_hooks)
    service.start(session, "hello")
    workspace = execution.launched[0].workspace
    (workspace / ".agents").mkdir()
    (workspace / ".agents" / "hooks.json").write_text("{}", encoding="utf-8")
    execution.lines = ["id\n", "wait\n"]
    service.consume_logs(session.id)
    question = open_question(service, session.id)
    with pytest.raises(UnsafeWorkspaceError):
        service.reply(session.id, question, "go on")
    (workspace / ".agents" / "hooks.json").unlink()
    assert service.reply(session.id, question, "go on").state is SessionState.RUNNING
    with pytest.raises(ValueError, match="not waiting"):
        service.reply(session.id, question, "go on")
