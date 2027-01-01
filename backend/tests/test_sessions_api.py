import os
import subprocess
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from shutil import rmtree
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from demo.fakes import NOW, FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.app.background import BackgroundLoop, KeepChecking
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import LimitWindow
from nightdokk.core.ports import NodeTimeoutError, ProviderEvent, TokenCounts, TokenUsageEvent
from support import GIT


class QuotaProvider(FakeProvider):
    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]:
        if line.strip() == "named-usage":
            return (TokenUsageEvent("test-model", TokenCounts(10, 4, 3, 2)),)
        return super().parse_stream_line(line)

    def fetch_quota(self) -> list[LimitWindow]:
        return [
            LimitWindow(
                provider="codex",
                account_id="default",
                window_kind="5h",
                remaining_pct=42,
                source="provider_telemetry",
                updated_at=NOW,
            )
        ]


@pytest.fixture
def no_background_work(monkeypatch: pytest.MonkeyPatch) -> None:
    run = BackgroundLoop.run

    def rest(loop: BackgroundLoop, _: Event, tried_to_recover: Event) -> None:
        stopped = Event()
        stopped.set()
        run(loop, stopped, tried_to_recover)

    monkeypatch.setattr(BackgroundLoop, "run", rest)


@pytest.fixture
def checkers(monkeypatch: pytest.MonkeyPatch) -> list[KeepChecking]:
    started: list[KeepChecking] = []

    def run(checker: KeepChecking, _: Event) -> None:
        started.append(checker)

    monkeypatch.setattr(KeepChecking, "run", run)
    return started


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def api(tmp_path: Path, clock: FakeClock) -> Iterator[tuple[TestClient, FakeExecutionNode, str]]:
    git = Path(GIT)
    repo = tmp_path / "repo"
    subprocess.run([git, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run(
        [
            git,
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "initial",
        ],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    execution = FakeExecutionNode()
    app = build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(tmp_path / "dock.db"),
        git_binary=git,
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=execution,
            providers={"codex": QuotaProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=clock,
            home=Path("/nonexistent-home"),
        ),
    )
    with TestClient(app) as client:
        project = client.post("/api/projects", json={"name": "Test", "repo_path": str(repo)})
        assert project.status_code == 201
        yield client, execution, str(project.json()["id"])


def _start(client: TestClient, project_id: str) -> str:
    response = client.post(
        "/api/sessions",
        json={
            "project_id": project_id,
            "title": "Session",
            "provider": "codex",
            "agent": "coder",
            "prompt": "Run tests",
            "tags": ["before"],
        },
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _wait_for(client: TestClient, session_id: str, expected: object, field: str = "state") -> None:
    deadline = monotonic() + 30
    while monotonic() < deadline:
        response = client.get(f"/api/sessions/{session_id}")
        assert response.status_code == 200
        if response.json()[field] == expected:
            return
        sleep(0.01)
    pytest.fail(f"Session did not reach {field} {expected}")


def _question(client: TestClient, session_id: str) -> int:
    question = client.get(f"/api/sessions/{session_id}").json()["question_id"]
    assert isinstance(question, int)
    return question


def test_create_session_validates_node(api: tuple[TestClient, FakeExecutionNode, str]) -> None:
    client, execution, project_id = api
    (node,) = client.get("/api/nodes").json()
    body = {
        "project_id": project_id,
        "title": "Session",
        "provider": "codex",
        "agent": "coder",
        "prompt": "Run tests",
    }
    rejected = client.post("/api/sessions", json={**body, "node_id": str(uuid4())})
    assert rejected.status_code == 422
    assert "configured local execution node" in rejected.json()["detail"]
    assert client.get("/api/sessions").json() == []
    execution.lines = ["done\n"]
    accepted = client.post("/api/sessions", json={**body, "node_id": node["id"]})
    assert accepted.status_code == 201
    assert accepted.json()["node_id"] == node["id"]
    _wait_for(client, accepted.json()["id"], "completed")


def test_list_nodes_and_session_usage(api: tuple[TestClient, FakeExecutionNode, str]) -> None:
    client, execution, project_id = api
    nodes = client.get("/api/nodes")
    assert nodes.status_code == 200
    (node,) = nodes.json()
    assert node["name"] == "local"
    assert node["transport"] == {"kind": "local"}
    assert node["status"] == "online"
    assert set(node["capabilities"]) == {"cpu", "xvfb"}

    execution.lines = ["named-usage\n", "done\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "completed")
    assert client.get(f"/api/sessions/{session_id}").json()["node_id"] == node["id"]
    response = client.get(f"/api/sessions/{session_id}/usage")
    assert response.status_code == 200
    usage = response.json()
    assert {row["model"]: row for row in usage["by_model"]} == {
        None: {
            "model": None,
            "input_tokens": 2,
            "output_tokens": 1,
            "cache_read_tokens": 0,
            "cache_write_tokens": 0,
        },
        "test-model": {
            "model": "test-model",
            "input_tokens": 10,
            "output_tokens": 4,
            "cache_read_tokens": 3,
            "cache_write_tokens": 2,
        },
    }
    assert usage["totals"] == {
        "input_tokens": 12,
        "output_tokens": 5,
        "cache_read_tokens": 3,
        "cache_write_tokens": 2,
    }
    assert client.get(f"/api/sessions/{uuid4()}/usage").status_code == 404


def test_create_filter_and_stream_terminal_events(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "progress\n", "done\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "completed")
    response = client.get(
        "/api/sessions",
        params={
            "project_id": project_id,
            "state": "completed",
            "tag": "before",
        },
    )
    assert response.status_code == 200
    assert [entry["id"] for entry in response.json()] == [session_id]
    assert client.get("/api/sessions", params={"tag": "after"}).json() == []
    sse = client.get(f"/api/sessions/{session_id}/events/stream")
    assert sse.headers["content-type"].startswith("text/event-stream")
    assert '"kind":"tool_call"' in sse.text
    assert '"finished_at"' not in sse.text
    assert "completed" in sse.text
    cursor = [line.split(": ", 1)[1] for line in sse.text.splitlines() if line.startswith("id: ")][
        -1
    ]
    assert (
        client.get(
            f"/api/sessions/{session_id}/events/stream", headers={"Last-Event-ID": cursor}
        ).text
        == "event: over\ndata: {}\n\n"
    )


def test_multipart_reply_and_artifact_download(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    execution.lines = ["done\n"]
    reply = client.post(
        f"/api/sessions/{session_id}/reply",
        data={"question": _question(client, session_id), "text": "Use the attached file"},
        files={"files": ("input.txt", b"sample", "text/plain")},
    )
    assert reply.status_code == 200, reply.text
    _wait_for(client, session_id, "completed")
    listed = client.get(f"/api/sessions/{session_id}/artifacts")
    assert listed.status_code == 200
    (artifact,) = listed.json()
    assert artifact["direction"] == "user_input"
    content = client.get(f"/api/sessions/{session_id}/artifacts/{artifact['id']}/content")
    assert content.status_code == 200 and content.content == b"sample"
    assert client.get(f"/api/sessions/{session_id}/artifacts/{uuid4()}/content").status_code == 404


def test_cancel_missing_and_provider_limits(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    response = client.post(f"/api/sessions/{session_id}/cancel")
    assert response.status_code == 200
    _wait_for(client, session_id, "cancelled")
    assert client.get(f"/api/sessions/{uuid4()}").status_code == 404
    assert client.post(f"/api/sessions/{session_id}/cancel").status_code == 409
    (quota,) = client.get("/api/limits").json()
    assert quota["remaining_pct"] == 42
    assert quota["source"] == "provider_telemetry"


def test_an_archive_closes_a_session(api: tuple[TestClient, FakeExecutionNode, str]) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    question = str(_question(client, session_id))

    assert client.post(f"/api/sessions/{session_id}/archive").status_code == 200
    _wait_for(client, session_id, False, "archiving")

    ended = client.get(f"/api/sessions/{session_id}").json()
    assert ended["state"] == "waiting_input"
    assert ended["archived_at"]
    assert client.get(f"/api/sessions/{session_id}/events/stream").status_code == 200
    answer = {"question": question, "text": "this file"}
    assert client.post(f"/api/sessions/{session_id}/reply", data=answer).status_code == 409
    assert client.post(f"/api/sessions/{session_id}/cancel").status_code == 409
    assert client.post(f"/api/sessions/{session_id}/archive").status_code == 200
    assert client.post(f"/api/sessions/{uuid4()}/archive").status_code == 404


def test_the_folder_of_the_files_is_known_while_it_exists(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    address = f"/api/sessions/{session_id}/files"
    workspace = execution.launched[0].workspace
    assert client.get(address).json() == {"path": str(workspace)}

    workspace.rename(workspace.with_name("moved"))
    assert client.get(address).json() == {"path": None}
    assert client.get(f"/api/sessions/{uuid4()}/files").status_code == 404


def _preview(client: TestClient, session_id: str) -> tuple[bool, bool | None]:
    response = client.get(f"/api/sessions/{session_id}/archive")
    assert response.status_code == 200
    return response.json()["stops_agent"], response.json()["uncommitted_changes"]


def test_a_single_session_is_not_cancelled_as_a_run(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")

    refused = client.post(f"/api/runs/{session_id}/cancel")

    assert refused.status_code == 409
    assert "POST /api/sessions/{id}/cancel" in refused.json()["detail"]
    assert client.get(f"/api/runs/{session_id}").json()["state"] == "waiting_input"


def _refuse(_: str) -> None:
    raise RuntimeError("podman stop failed")


def test_the_question_before_an_archive_knows_what_it_stops_and_deletes(
    api: tuple[TestClient, FakeExecutionNode, str],
    monkeypatch: pytest.MonkeyPatch,
    clock: FakeClock,
) -> None:
    client, execution, project_id = api
    is_over = Event()

    def work(_: str) -> Iterator[str]:
        is_over.wait(5)
        yield from ()

    monkeypatch.setattr(execution, "stream_logs", work)
    session_id = _start(client, project_id)
    assert _preview(client, session_id) == (True, False)

    workspace = execution.launched[0].workspace
    (workspace / "draft.txt").write_text("not committed")
    assert _preview(client, session_id) == (True, True)

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", _refuse)
        accepted = client.post(f"/api/sessions/{session_id}/archive")
        assert (accepted.status_code, accepted.json()["archiving"]) == (200, True)
        shown = client.get(f"/api/runs/{session_id}").json()
        assert (shown["state"], shown["reason"]) == ("running", {"kind": "cancelling"})
        assert shown["archived_at"] is None
    clock.offset += timedelta(seconds=10)
    _wait_for(client, session_id, False, "archiving")
    is_over.set()
    assert _preview(client, session_id) == (False, True)

    (workspace / ".git" / "HEAD").unlink()
    assert _preview(client, session_id) == (False, None)
    rmtree(workspace)
    assert _preview(client, session_id) == (False, False)
    assert client.get(f"/api/sessions/{uuid4()}/archive").status_code == 404


def test_a_pause_no_longer_says_when_it_resumes_once_an_archive_is_accepted(
    api: tuple[TestClient, FakeExecutionNode, str], clock: FakeClock
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "quota\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "paused_limit")
    paused = client.get(f"/api/runs/{session_id}").json()
    assert (paused["reason"]["kind"], paused["archived_at"]) == ("usage_limit", None)

    execution.available = False
    assert client.post(f"/api/sessions/{session_id}/archive").json()["archiving"] is True
    waiting = client.get(f"/api/runs/{session_id}").json()
    assert (waiting["state"], waiting["reason"]) == ("paused_limit", None)
    assert (waiting["archiving"], waiting["archived_at"]) == (True, None)
    execution.available = True
    clock.offset += timedelta(seconds=10)
    _wait_for(client, session_id, False, "archiving")

    archived = client.get(f"/api/runs/{session_id}").json()
    assert (archived["state"], archived["reason"]) == ("paused_limit", None)
    assert archived["archiving"] is False
    assert archived["archived_at"]


def _still_run(execution: FakeExecutionNode) -> None:
    execution.stopped.clear()
    execution.exited.clear()


@pytest.mark.parametrize("podman_answers", [False, True])
def test_a_cancel_is_accepted_and_shown_until_its_container_has_stopped(
    api: tuple[TestClient, FakeExecutionNode, str],
    monkeypatch: pytest.MonkeyPatch,
    clock: FakeClock,
    *,
    podman_answers: bool,
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    question = str(_question(client, session_id))
    refused = Event()

    def refuse(_: str) -> None:
        execution.available = podman_answers
        refused.set()
        raise RuntimeError("podman stop failed")

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", refuse)
        _still_run(execution)
        for _ in range(2):
            accepted = client.post(f"/api/sessions/{session_id}/cancel")
            assert accepted.status_code == 200, accepted.text
            assert accepted.json()["cancelling"] is True
        assert refused.wait(5)
        run = client.get(f"/api/runs/{session_id}").json()
        assert (run["state"], run["reason"]) == ("waiting_input", {"kind": "cancelling"})
        assert run["question"] is None
        answer = {"question": question, "text": "this file"}
        assert client.post(f"/api/sessions/{session_id}/reply", data=answer).status_code != 200

    execution.available = True
    clock.offset += timedelta(seconds=10)
    _wait_for(client, session_id, "cancelled")
    ended = client.get(f"/api/sessions/{session_id}").json()
    assert ended["cancelling"] is False
    assert client.post(f"/api/sessions/{session_id}/cancel").status_code == 409


def test_a_reply_answers_503_when_stopping_the_old_container_times_out(
    no_background_work: None,
    api: tuple[TestClient, FakeExecutionNode, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    question = str(client.get(f"/api/sessions/{session_id}").json()["question_id"])
    answer = {"question": question, "text": "one"}

    def hang(_: str) -> None:
        raise NodeTimeoutError

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", hang)
        _still_run(execution)
        refused = client.post(f"/api/sessions/{session_id}/reply", data=answer)
    assert refused.status_code == 503
    assert client.get(f"/api/sessions/{session_id}").json()["state"] == "waiting_input"
    assert len(execution.launched) == 1

    assert client.post(f"/api/sessions/{session_id}/reply", data=answer).status_code == 200
    assert len(execution.launched) == 2


def test_rate_limit_event_replaces_quota_window(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    assert client.get("/api/limits").json()[0]["remaining_pct"] == 42
    execution.lines = ["id\n", "quota\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "paused_limit")

    (quota,) = client.get("/api/limits").json()
    assert quota["provider"] == "codex"
    assert quota["window_kind"] == "5h"
    assert quota["remaining_pct"] == 0.0
    assert quota["resets_at"] == "2026-12-11T00:05:00Z"
    assert quota["source"] == "rate_limit_signal"


def test_oversized_reply_does_not_store_partial_attachments(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    response = client.post(
        f"/api/sessions/{session_id}/reply",
        data={"question": _question(client, session_id), "text": "Use both files"},
        files=[
            ("files", ("first.txt", b"first", "text/plain")),
            ("files", ("large.bin", bytes(25 * 1024 * 1024), "application/octet-stream")),
        ],
    )
    assert response.status_code == 413
    assert client.get(f"/api/sessions/{session_id}/artifacts").json() == []
    assert client.get(f"/api/sessions/{session_id}").json()["state"] == "waiting_input"


@pytest.mark.parametrize("by_path", [False, True])
def test_create_clones_selected_worktree(
    api: tuple[TestClient, FakeExecutionNode, str], tmp_path: Path, by_path: bool
) -> None:
    client, execution, project_id = api
    repo = tmp_path / "repo"
    worktree = tmp_path / "feature-worktree"
    subprocess.run(
        [GIT, "worktree", "add", "-b", "feature", str(worktree)],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    marker = worktree / "feature.txt"
    marker.write_text("feature checkout", encoding="utf-8")
    subprocess.run([GIT, "add", "feature.txt"], cwd=worktree, check=True)
    subprocess.run(
        [
            GIT,
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "-m",
            "feature commit",
        ],
        cwd=worktree,
        check=True,
        capture_output=True,
    )
    execution.lines = ["done\n"]
    source_ref = str(worktree.resolve()) if by_path else "feature"
    body = {
        "project_id": project_id,
        "title": "Session",
        "provider": "codex",
        "agent": "coder",
        "prompt": "Run tests",
        "source_ref": source_ref,
    }
    invalid = client.post("/api/sessions", json={**body, "source_ref": str(tmp_path)})
    assert invalid.status_code == 422
    assert client.get("/api/sessions").json() == []
    response = client.post("/api/sessions", json=body)
    assert response.status_code == 201, response.text
    assert response.json()["source_ref"] == source_ref
    _wait_for(client, response.json()["id"], "completed")
    assert (execution.launched[-1].workspace / marker.name).read_text() == "feature checkout"
    assert not (repo / marker.name).exists()


def test_an_unreadable_worktree_only_blocks_sessions_started_from_it(
    api: tuple[TestClient, FakeExecutionNode, str], tmp_path: Path
) -> None:
    client, execution, project_id = api
    closed = tmp_path / "closed"
    subprocess.run(
        [GIT, "worktree", "add", "-b", "closed", str(closed)],
        cwd=tmp_path / "repo",
        check=True,
        capture_output=True,
    )
    execution.lines = ["done\n"]
    body = {
        "project_id": project_id,
        "title": "Session",
        "provider": "codex",
        "agent": "coder",
        "prompt": "Run tests",
    }
    closed.chmod(0)

    try:
        if os.access(closed, os.R_OK):
            pytest.skip("this process can enter a folder without permissions")
        refused = client.post("/api/sessions", json={**body, "source_ref": "closed"})
        saved_after_refusal = client.get("/api/sessions").json()
        started = client.post("/api/sessions", json={**body, "source_ref": "main"})
    finally:
        closed.chmod(0o700)

    assert refused.status_code == 422
    assert refused.json()["detail"] == f"Cannot read the worktree folder {closed.resolve()}"
    assert saved_after_refusal == []
    assert started.status_code == 201, started.text
    _wait_for(client, started.json()["id"], "completed")


def test_project_with_session_cannot_be_deleted(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["done\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "completed")

    response = client.delete(f"/api/projects/{project_id}")

    assert response.status_code == 409
    assert "dependent records" in response.json()["detail"]
    assert client.get(f"/api/projects/{project_id}").status_code == 200
    assert client.get(f"/api/sessions/{session_id}").status_code == 200


def test_a_stop_is_returned_by_the_api_and_acknowledged_once(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["signed out"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "failed")
    stop = client.get(f"/api/sessions/{session_id}").json()["stop"]
    assert stop == {"number": 1, "kind": "sign_in", "acknowledged": False}
    url = f"/api/sessions/{session_id}/stop/acknowledge"
    assert client.post(url, json={"number": 2}).status_code == 409
    acknowledged = client.post(url, json={"number": 1})
    assert acknowledged.json()["stop"] == {"number": 1, "kind": "sign_in", "acknowledged": True}


def test_an_answer_names_the_question_it_answers(
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    execution.lines = ["done\n"]
    response = client.post(
        f"/api/sessions/{session_id}/reply",
        data={"question": _question(client, session_id), "text": "yes"},
    )
    assert response.status_code == 200, response.text
    _wait_for(client, session_id, "completed")


@pytest.mark.parametrize("stale", ["older", "unknown", "answered"])
def test_an_answer_to_a_question_that_is_not_current_is_refused_and_changes_nothing(
    api: tuple[TestClient, FakeExecutionNode, str], stale: str
) -> None:
    client, execution, project_id = api
    execution.lines = ["id\n", "wait\n"]
    session_id = _start(client, project_id)
    _wait_for(client, session_id, "waiting_input")
    current = _question(client, session_id)
    if stale == "answered":
        execution.lines = ["wait\n"]
        client.post(f"/api/sessions/{session_id}/reply", data={"question": current, "text": "one"})
        _wait_for(client, session_id, "waiting_input")
        question = current
    else:
        question = current - 1 if stale == "older" else current + 100
    before = client.get(f"/api/sessions/{session_id}").json()
    launched = len(execution.launched)
    response = client.post(
        f"/api/sessions/{session_id}/reply",
        data={"question": question, "text": "late"},
        files={"files": ("input.txt", b"sample", "text/plain")},
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "This question is no longer the current one"
    assert client.get(f"/api/sessions/{session_id}").json() == before
    assert len(execution.launched) == launched
    assert client.get(f"/api/sessions/{session_id}/artifacts").json() == []


def test_the_connections_are_checked_beside_the_background_loop(
    no_background_work: None,
    checkers: list[KeepChecking],
    api: tuple[TestClient, FakeExecutionNode, str],
) -> None:
    assert len(checkers) == 1
