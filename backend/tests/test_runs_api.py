import subprocess
from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from time import monotonic, sleep
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.ports import ErrorEvent, ProviderEvent, TokenUsageEvent
from support import GIT

IDENTITY = (GIT, "-c", "user.name=T", "-c", "user.email=t@example.com")
COUNTS = ("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens")

BUILD = """\
version: 1
name: build
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: implement
    agent: coder
    prompt: Implement it.
    on_success: verify
  - id: verify
    agent: reviewer
    prompt: Verify it.
    on_failure: verify
    max_retries: 1
"""

RETRY = """\
version: 1
name: retry
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: fix_loop
    agent: coder
    prompt: Fix the failure.
    on_failure: fix_loop
    max_retries: 1
"""

ONE_STEP = """\
version: 1
name: single
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: try
    agent: coder
    prompt: Break it.
"""


ASKING = """\
version: 1
name: asking
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: ask
    agent: coder
    prompt: Ask
"""


class FailingProvider(FakeProvider):
    def build_command(
        self, prompt: str, resume_session_id: str | None, mode: str
    ) -> tuple[str, ...]:
        if prompt == "Explode":
            raise ValueError("the provider has a bug")
        return super().build_command(prompt, resume_session_id, mode)

    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]:
        if line.strip() == "failure":
            return (ErrorEvent("failed"),)
        return tuple(
            TokenUsageEvent("codex-test", event.counts, event.total_of)
            if isinstance(event, TokenUsageEvent)
            else event
            for event in super().parse_stream_line(line)
        )


class ScriptedNode(FakeExecutionNode):
    def __init__(self) -> None:
        super().__init__()
        self.check_exit_code = 0

    def stream_logs(self, container_id: str) -> Iterator[str]:
        if container_id.startswith("check-"):
            yield from super().stream_logs(container_id)
            return
        prompt = self.launched[int(container_id) - 1].command[-1]
        attempts = sum(spec.command[-1] == prompt for spec in self.launched)
        script = {
            "Finish": ["progress", "progress", "done"],
            "Ask": ["id", "progress", "wait"],
            "yes": ["progress", "done"],
            "Break it.": ["progress", "failure"],
            "Implement it.": ["progress", "done"],
            "Verify it.": ["progress", "failure"] if attempts == 1 else ["done"],
            "Fix the failure.": ["progress", "failure"],
        }
        yield from script[prompt]


def _app(tmp_path: Path, flags: FeatureFlags) -> FastAPI:
    return build_app(
        flags=flags,
        database=DatabaseFiles(tmp_path / "dock.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=ScriptedNode(),
            providers={"codex": FailingProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )


@pytest.fixture
def runs_api(tmp_path: Path) -> Iterator[tuple[TestClient, str, Database]]:
    repo = tmp_path / "repo"
    subprocess.run([GIT, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run(
        [*IDENTITY, "commit", "--allow-empty", "-m", "initial"],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    with TestClient(_app(tmp_path, FeatureFlags())) as client:
        project = client.post("/api/projects", json={"name": "Test", "repo_path": str(repo)})
        assert project.status_code == 201
        yield client, str(project.json()["id"]), Database(tmp_path / "dock.db")


def _settled(
    client: TestClient, expected: dict[str, str], stages: dict[str, str] | None = None
) -> list[dict[str, Any]]:
    deadline = monotonic() + 30
    while True:
        runs: list[dict[str, Any]] = client.get("/api/runs").json()
        states = {run["title"]: run["state"] for run in runs}
        reached = {run["title"]: run["stage"] for run in runs if run["title"] in (stages or {})}
        if states == expected and reached == (stages or {}):
            return runs
        assert monotonic() < deadline, f"Runs did not settle: {states}"
        sleep(0.05)


def _token_usage(database: Database) -> dict[str, dict[str, int]]:
    with database.connect() as conn:
        rows = conn.execute(
            f"SELECT session_id, {', '.join(f'SUM({name})' for name in COUNTS)} "  # noqa: S608
            "FROM token_usage GROUP BY session_id"
        ).fetchall()
    return {str(row[0]): dict(zip(COUNTS, map(int, row[1:]), strict=True)) for row in rows}


def _total(rows: list[dict[str, int]]) -> dict[str, int]:
    return {name: sum(row[name] for row in rows) for name in COUNTS}


def test_every_session_and_workflow_run_is_returned_with_its_usage(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, database = runs_api
    for title in ("Finish", "Ask", "Break it."):
        body = {"project_id": project_id, "title": title, "provider": "codex"}
        created = client.post("/api/sessions", json={**body, "agent": "coder", "prompt": title})
        assert created.status_code == 201, created.text
    for pipeline in (BUILD, RETRY, ONE_STEP):
        created = client.post(
            "/api/orchestrators", json={"project_id": project_id, "yaml": pipeline}
        )
        assert created.status_code == 201, created.text

    runs = _settled(
        client,
        {
            "Finish": "completed",
            "Ask": "waiting_input",
            "Break it.": "failed",
            "build": "completed",
            "retry": "failed",
            "single": "failed",
        },
    )

    sessions = client.get("/api/sessions").json()
    owners = Counter(session_id for run in runs for session_id in run["session_ids"])
    assert owners == Counter(session["id"] for session in sessions)
    by_title = {run["title"]: run for run in runs}
    with database.connect() as conn, conn:
        conn.execute("INSERT INTO run_tags VALUES (?, 'ci')", (by_title["build"]["id"],))
    tagged = client.get(f"/api/runs/{by_title['build']['id']}").json()
    assert tagged["tags"] == ["ci"]
    assert [len(by_title[name]["session_ids"]) for name in ("build", "retry", "single")] == [
        3,
        2,
        1,
    ]
    usage = _token_usage(database)
    assert _total([run["usage"] for run in runs]) == _total(list(usage.values()))
    for run in runs:
        rows = [usage[session_id] for session_id in run["session_ids"] if session_id in usage]
        assert run["usage"] == _total(rows)
    assert by_title["build"]["usage"]["input_tokens"] == 5 + 2 + 5 + 2
    assert by_title["Finish"]["usage"] == {**_total([]), "input_tokens": 7, "output_tokens": 4}


def test_each_run_says_why_it_stopped(runs_api: tuple[TestClient, str, Database]) -> None:
    client, project_id, _ = runs_api
    body = {"project_id": project_id, "title": "Break it.", "provider": "codex", "agent": "coder"}
    assert client.post("/api/sessions", json={**body, "prompt": "Break it."}).status_code == 201
    for pipeline in (RETRY, ONE_STEP):
        created = client.post(
            "/api/orchestrators", json={"project_id": project_id, "yaml": pipeline}
        )
        assert created.status_code == 201, created.text

    runs = _settled(client, {"Break it.": "failed", "retry": "failed", "single": "failed"})

    reasons = {run["title"]: run["reason"] for run in runs}
    assert reasons == {
        "Break it.": {"kind": "session_failed", "error": "failed"},
        "retry": {"kind": "retries_exhausted", "step_id": "fix_loop"},
        "single": {"kind": "step_failed", "step_id": "try"},
    }
    retry = next(run for run in runs if run["title"] == "retry")
    stored = client.get(f"/api/orchestrators/{retry['id']}").json()
    assert stored["failure"] == reasons["retry"]
    assert retry["finished_at"] == stored["updated_at"]
    assert retry["current_step_id"] == "fix_loop"


def test_one_run_is_found_by_its_id_and_steps_are_not_runs(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, _ = runs_api
    created = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": ONE_STEP})
    assert created.status_code == 201, created.text
    (run,) = _settled(client, {"single": "failed"})

    assert client.get(f"/api/runs/{run['id']}").json() == run
    assert client.get(f"/api/runs/{run['session_ids'][0]}").status_code == 404
    assert client.get(f"/api/runs?project_id={project_id}").json() == [run]
    assert client.get(f"/api/runs?project_id={uuid4()}").json() == []


def _start_sessions(client: TestClient, project_id: str, count: int) -> list[str]:
    body = {"project_id": project_id, "provider": "codex", "agent": "coder", "prompt": "Finish"}
    created = [
        client.post("/api/sessions", json={**body, "title": f"Job {n}"}) for n in range(count)
    ]
    assert all(response.status_code == 201 for response in created)
    return [str(response.json()["id"]) for response in created]


def test_only_runs_with_a_question_you_can_still_answer_are_listed_as_asking(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, database = runs_api
    body = {"project_id": project_id, "provider": "codex", "agent": "coder"}
    for title, prompt in (("open", "Ask"), ("put away", "Ask"), ("over", "Finish")):
        created = client.post("/api/sessions", json={**body, "title": title, "prompt": prompt})
        assert created.status_code == 201, created.text
    client.post("/api/orchestrators", json={"project_id": project_id, "yaml": ASKING})
    waiting = {"open": "waiting_input", "asking": "waiting_input", "over": "completed"}
    runs = _settled(client, {**waiting, "put away": "waiting_input"})
    with database.write() as conn:
        conn.execute("UPDATE sessions SET archived_at = created_at WHERE title = 'put away'")
    assert {run["title"] for run in runs if run["question"]} == {"open", "asking", "put away"}

    asking = client.get("/api/runs?asking=true").json()
    sessions = client.get("/api/runs?asking=true&kind=session").json()

    assert {run["title"] for run in asking} == {"open", "asking"}
    assert all(run["question"] for run in asking)
    assert [run["title"] for run in sessions] == ["open"]


def test_runs_come_in_pages_newest_first(runs_api: tuple[TestClient, str, Database]) -> None:
    client, project_id, _ = runs_api
    _start_sessions(client, project_id, 5)
    everything = client.get("/api/runs").json()

    first = client.get("/api/runs?limit=2").json()
    second = client.get(f"/api/runs?limit=2&before={first[-1]['id']}").json()
    last = client.get(f"/api/runs?limit=2&before={second[-1]['id']}").json()

    assert [run["id"] for run in first + second + last] == [run["id"] for run in everything]
    assert len(last) == 1
    assert client.get(f"/api/runs?before={uuid4()}").status_code == 404
    assert client.get("/api/runs?limit=0").status_code == 422
    assert client.get("/api/runs?limit=501").status_code == 422


def test_only_mistakes_in_a_session_request_are_client_errors(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, _ = runs_api
    body = {"project_id": project_id, "title": "x", "agent": "coder", "prompt": "Finish"}

    unknown_ref = client.post(
        "/api/sessions", json={**body, "provider": "codex", "source_ref": "nowhere"}
    )
    unconfigured = client.post("/api/sessions", json={**body, "provider": "claude"})
    missing = client.post(
        "/api/sessions", json={**body, "provider": "codex", "project_id": str(uuid4())}
    )

    assert unknown_ref.status_code == 422
    assert "source ref 'nowhere'" in unknown_ref.json()["detail"]
    assert unconfigured.status_code == 422
    assert missing.status_code == 404
    with pytest.raises(ValueError, match="the provider has a bug"):
        client.post("/api/sessions", json={**body, "provider": "codex", "prompt": "Explode"})


def test_workflow_history_stays_listed_after_a_restart_with_workflows_off(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    subprocess.run([GIT, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run([*IDENTITY, "commit", "--allow-empty", "-m", "initial"], cwd=repo, check=True)
    with TestClient(_app(tmp_path, FeatureFlags())) as client:
        project = client.post("/api/projects", json={"name": "Test", "repo_path": str(repo)})
        body = {"project_id": project.json()["id"], "yaml": ONE_STEP}
        assert client.post("/api/orchestrators", json=body).status_code == 201
        (run,) = _settled(client, {"single": "failed"})

    with TestClient(_app(tmp_path, FeatureFlags(yaml_orchestrator=False))) as client:
        assert client.get("/api/runs").json() == [run]
        assert client.get(f"/api/runs/{run['id']}").json() == run
        assert client.get(f"/api/orchestrators/{run['id']}").status_code == 403


def test_runs_can_be_listed_by_kind(runs_api: tuple[TestClient, str, Database]) -> None:
    client, project_id, _ = runs_api
    _start_sessions(client, project_id, 2)
    created = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": ONE_STEP})
    assert created.status_code == 201
    workflow_id = created.json()["id"]

    workflows = client.get("/api/runs?kind=workflow&limit=1").json()
    sessions = client.get("/api/runs?kind=session").json()

    assert [run["id"] for run in workflows] == [workflow_id]
    assert len(sessions) == 2
    assert {run["kind"] for run in sessions} == {"session"}
    assert client.get("/api/runs?kind=other").status_code == 422


def test_a_run_carries_the_tags_its_session_was_started_with(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, _ = runs_api
    body = {"project_id": project_id, "title": "Finish", "provider": "codex", "agent": "coder"}
    created = client.post("/api/sessions", json={**body, "prompt": "Finish", "tags": ["b", "a"]})
    assert created.status_code == 201, created.text

    run = client.get(f"/api/runs/{created.json()['id']}").json()

    assert run["tags"] == ["a", "b"]


class CommittingNode(ScriptedNode):
    def __init__(self) -> None:
        super().__init__()
        self.check_exit_code = None

    def stream_logs(self, container_id: str) -> Iterator[str]:
        if container_id.startswith("check-"):
            yield from super().stream_logs(container_id)
            return
        spec = self.launched[int(container_id) - 1]
        subprocess.run(
            [*IDENTITY, "commit", "--allow-empty", "-m", container_id],
            cwd=spec.workspace,
            check=True,
        )
        yield "failure" if spec.command[-1] == "Fix the failure." else "done"


def _committing_app(tmp_path: Path) -> FastAPI:
    return build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(tmp_path / "dock.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=CommittingNode(),
            providers={"codex": FailingProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=tmp_path / "repo",
        ),
    )


def _stage(tmp_path: Path, run_id: str) -> tuple[str, str]:
    with TestClient(_committing_app(tmp_path)) as client:
        one = client.get(f"/api/runs/{run_id}").json()
        (listed,) = client.get("/api/runs").json()
    return one["stage"], listed["stage"]


def _pass_checks_and_review(database: Database, run_id: str, commit: str) -> None:
    with database.write() as conn:
        conn.execute(
            "UPDATE run_commits SET checks_passed = 1, reviewed = 1 "
            "WHERE run_id = ? AND commit_sha = ?",
            (run_id, commit),
        )


def _committing_run(tmp_path: Path, pipeline: str, settled: dict[str, str]) -> dict[str, Any]:
    repo = tmp_path / "repo"
    subprocess.run([GIT, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run([*IDENTITY, "commit", "--allow-empty", "-m", "initial"], cwd=repo, check=True)
    with TestClient(_committing_app(tmp_path)) as client:
        project = client.post("/api/projects", json={"name": "Test", "repo_path": str(repo)})
        body = {"project_id": project.json()["id"], "yaml": pipeline}
        created = client.post("/api/orchestrators", json=body)
        assert created.status_code == 201, created.text
        waiting = {title: "checks" for title, state in settled.items() if state == "running"}
        (run,) = _settled(client, settled, waiting)
    return run


def test_a_run_whose_last_step_failed_stays_in_work(tmp_path: Path) -> None:
    run = _committing_run(tmp_path, RETRY, {"retry": "failed"})

    assert run["stage"] == "work"
    with Database(tmp_path / "dock.db").connect() as conn:
        rows = conn.execute("SELECT handed_over FROM run_commits").fetchall()
    assert [row[0] for row in rows] == [0, 0]


def test_a_run_keeps_its_stage_across_a_restart_and_a_new_commit_resets_it(
    tmp_path: Path,
) -> None:
    database = Database(tmp_path / "dock.db")
    run = _committing_run(tmp_path, ONE_STEP, {"single": "running"})
    run_id = str(run["id"])
    head = subprocess.run(
        [GIT, "rev-parse", f"nightdokk/{run_id}"],
        cwd=tmp_path / "repo",
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()

    assert run["stage"] == "checks"
    assert (run["state"], run["question"], run["reason"]) == ("running", None, None)
    assert _stage(tmp_path, run_id) == ("checks", "checks")

    _pass_checks_and_review(database, run_id, head)
    assert _stage(tmp_path, run_id) == ("review", "review")

    runs = SqliteOrchestratorRepository(database)
    runs.record_head(UUID(run_id), "f" * 40, handed_over=False)
    assert _stage(tmp_path, run_id) == ("work", "work")

    runs.record_head(UUID(run_id), "f" * 40, handed_over=True)
    runs.record_head(UUID(run_id), "f" * 40, handed_over=False)
    assert _stage(tmp_path, run_id) == ("checks", "checks")


def test_a_run_whose_step_asks_is_waiting_for_you_with_the_question_to_answer(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, _ = runs_api
    created = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": ASKING})
    assert created.status_code == 201, created.text
    (run,) = _settled(client, {"asking": "waiting_input"})

    step = client.get(f"/api/sessions/{run['session_ids'][0]}").json()
    question = run["question"]
    assert question["session_id"] == step["id"]
    assert question["id"] == step["question_id"]
    assert question["prompt"]
    stale = client.post(
        f"/api/sessions/{step['id']}/reply", data={"question": question["id"] + 1, "text": "x"}
    )
    assert stale.status_code == 409
    answered = client.post(
        f"/api/sessions/{step['id']}/reply", data={"question": question["id"], "text": "yes"}
    )
    assert answered.status_code == 200, answered.text
    (finished,) = _settled(client, {"asking": "completed"})
    assert finished["question"] is None


def test_a_question_whose_event_was_pruned_still_lists_the_run(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, database = runs_api
    client.post("/api/orchestrators", json={"project_id": project_id, "yaml": ASKING})
    (run,) = _settled(client, {"asking": "waiting_input"})
    with database.write() as conn:
        conn.execute("DELETE FROM events WHERE kind = 'input_requested'")
    listed = client.get("/api/runs")
    assert listed.status_code == 200
    (pruned,) = [entry for entry in listed.json() if entry["id"] == run["id"]]
    assert pruned["question"]["id"] == run["question"]["id"]
    assert pruned["question"]["prompt"] == "This question is no longer available."


def test_each_step_of_a_run_lists_its_models_and_tokens(
    runs_api: tuple[TestClient, str, Database],
) -> None:
    client, project_id, _ = runs_api
    created = client.post("/api/orchestrators", json={"project_id": project_id, "yaml": BUILD})
    assert created.status_code == 201, created.text
    (run,) = _settled(client, {"build": "completed"})

    steps = client.get(f"/api/runs/{run['id']}").json()["steps"]
    assert [step["session_id"] for step in steps] == run["session_ids"]
    assert {model for step in steps for model in step["models"]} == {"codex-test"}
    assert steps[0]["usage"]["input_tokens"] == 5 + 2
    assert _total([step["usage"] for step in steps]) == run["usage"]
