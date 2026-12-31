import subprocess
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from support import GIT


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
    (repo_path / "README.md").write_text("# Nightdokk API test repo\n", encoding="utf-8")
    _git(repo_path, "add", "README.md")
    _git(repo_path, "commit", "-m", "initial commit")
    return _git(repo_path, "rev-parse", "HEAD")


def _make_client(tmp_path: Path) -> TestClient:
    app = build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(tmp_path / "test.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=FakeExecutionNode(),
            providers={"codex": FakeProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )
    return TestClient(app)


def test_projects_crud_and_worktrees_flow(tmp_path: Path, isolated_git_env: None) -> None:
    repo = tmp_path / "repo"
    head_sha = _init_repo_with_commit(repo)
    wt_root = tmp_path / "worktrees"
    wt_root.mkdir()
    feature_wt = wt_root / "feature-a"
    _git(repo, "worktree", "add", str(feature_wt), "-b", "feature-a")
    (feature_wt / "untracked.txt").write_text("dirty\n", encoding="utf-8")

    client = _make_client(tmp_path)

    create_resp = client.post(
        "/api/projects",
        json={
            "name": "nightdokk",
            "repo_path": str(repo),
            "worktrees_root": str(wt_root),
            "default_branch": "main",
            "theme": {
                "accent_color": "#3B82F6",
                "background_style": "tint",
                "badge_icon": "rocket",
            },
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    project_id = created["id"]
    assert created["name"] == "nightdokk"
    assert created["repo_path"] == str(repo)
    assert created["worktrees_root"] == str(wt_root)
    assert created["theme"] == {
        "accent_color": "#3B82F6",
        "background_style": "tint",
        "badge_icon": "rocket",
    }

    list_resp = client.get("/api/projects")
    assert list_resp.status_code == 200
    assert list_resp.json() == [created]

    get_resp = client.get(f"/api/projects/{project_id}")
    assert get_resp.status_code == 200
    assert get_resp.json() == created

    wt_resp = client.get(f"/api/projects/{project_id}/worktrees")
    assert wt_resp.status_code == 200
    worktrees = wt_resp.json()
    assert len(worktrees) == 2
    branches = {wt["branch"]: wt for wt in worktrees}
    assert branches["main"]["path"] == str(repo.resolve())
    assert branches["main"]["head_sha"] == head_sha
    assert branches["feature-a"]["path"] == str(feature_wt.resolve())
    assert (branches["main"]["is_dirty"], branches["feature-a"]["is_dirty"]) == (False, True)

    del_resp = client.delete(f"/api/projects/{project_id}")
    assert del_resp.status_code == 204

    after_del = client.get(f"/api/projects/{project_id}")
    assert after_del.status_code == 404


def test_projects_error_mapping_and_validation(
    tmp_path: Path, isolated_git_env: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = tmp_path / "repo"
    _init_repo_with_commit(repo)
    non_git_dir = tmp_path / "plain"
    non_git_dir.mkdir()

    client = _make_client(tmp_path)

    first = client.post("/api/projects", json={"name": "dup", "repo_path": str(repo)})
    assert first.status_code == 201

    duplicate = client.post("/api/projects", json={"name": "dup", "repo_path": str(repo)})
    assert duplicate.status_code == 409

    missing_dir = client.post(
        "/api/projects",
        json={"name": "missing", "repo_path": str(tmp_path / "does-not-exist")},
    )
    assert missing_dir.status_code == 400

    not_git = client.post(
        "/api/projects",
        json={"name": "plain", "repo_path": str(non_git_dir)},
    )
    assert not_git.status_code == 400

    bare_repo = tmp_path / "bare"
    _git(tmp_path, "clone", "--bare", str(repo), str(bare_repo))
    bare = client.post("/api/projects", json={"name": "bare", "repo_path": str(bare_repo)})
    assert bare.status_code == 400
    assert "bare repositories" in bare.json()["detail"]

    monkeypatch.chdir(tmp_path)
    relative = client.post(
        "/api/projects",
        json={"name": "rel", "repo_path": "repo"},
    )
    assert relative.status_code == 400

    extra_field = client.post(
        "/api/projects",
        json={"name": "extra", "repo_path": str(repo), "unexpected": True},
    )
    assert extra_field.status_code == 422

    empty_name = client.post(
        "/api/projects",
        json={"name": "", "repo_path": str(repo)},
    )
    assert empty_name.status_code == 422

    unknown_id = str(uuid4())
    assert client.get(f"/api/projects/{unknown_id}").status_code == 404
    assert client.delete(f"/api/projects/{unknown_id}").status_code == 404
    assert client.get(f"/api/projects/{unknown_id}/worktrees").status_code == 404
    assert client.get("/api/projects/not-a-uuid").status_code == 422
