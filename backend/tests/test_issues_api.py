import subprocess
from collections.abc import Iterator
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from support import GIT

IDENTITY = (GIT, "-c", "user.name=T", "-c", "user.email=t@example.com")
ISSUE = {"title": "Login fails", "priority": "P1", "tags": ["auth", " auth ", "bug"]}
DECISIONS = (
    "fix_now",
    "out_of_plan",
    "not_a_problem",
    "duplicate",
    "deferred",
    "needs_you",
)


def _build(tmp_path: Path) -> TestClient:
    repo = tmp_path / "repo"
    subprocess.run([GIT, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run(
        [*IDENTITY, "commit", "--allow-empty", "-m", "initial"],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    node = FakeExecutionNode()
    node.lines = ["done"]
    app = build_app(
        flags=FeatureFlags(yaml_orchestrator=False),
        database=DatabaseFiles(tmp_path / "dock.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=node,
            providers={"claude": FakeProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=repo,
        ),
    )
    return TestClient(app)


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    with _build(tmp_path) as started:
        yield started


@pytest.fixture
def run_id(client: TestClient) -> str:
    created = client.post("/api/runs", json={"task": "Do it"})
    assert created.status_code == 201, created.text
    return str(created.json()["id"])


def test_an_issue_added_by_the_user_is_listed_with_its_source_and_no_decision(
    client: TestClient, run_id: str
) -> None:
    added = client.post(f"/api/runs/{run_id}/issues", json={**ISSUE, "process_cause": "No test"})
    assert added.status_code == 201, added.text

    assert client.get(f"/api/runs/{run_id}/issues").json() == [added.json()]
    issue = added.json()
    assert (issue["source"], issue["found_by"], issue["run_id"]) == ("user", None, run_id)
    assert (issue["priority"], issue["tags"]) == ("P1", ["auth", "bug"])
    assert issue["process_cause"] == "No test"
    assert issue["decision"] is None


def test_issues_of_other_runs_are_not_listed(client: TestClient, run_id: str) -> None:
    other = client.post("/api/runs", json={"task": "Another"}).json()["id"]
    client.post(f"/api/runs/{run_id}/issues", json=ISSUE)

    assert client.get(f"/api/runs/{other}/issues").json() == []


def test_a_decision_with_its_reason_and_usefulness_is_kept(client: TestClient, run_id: str) -> None:
    issue = client.post(f"/api/runs/{run_id}/issues", json=ISSUE).json()

    decided = client.put(
        f"/api/issues/{issue['id']}/decision",
        json={"kind": "deferred", "reason": "Not now", "useful": True},
    )

    assert decided.status_code == 200, decided.text
    assert client.get(f"/api/runs/{run_id}/issues").json() == [decided.json()]
    assert decided.json()["decision"] == {"kind": "deferred", "reason": "Not now", "useful": True}


def test_every_decision_of_the_fixed_list_is_accepted(client: TestClient, run_id: str) -> None:
    issue = client.post(f"/api/runs/{run_id}/issues", json=ISSUE).json()

    for decision in DECISIONS:
        response = client.put(
            f"/api/issues/{issue['id']}/decision", json={"kind": decision, "reason": "Why"}
        )
        assert response.json()["decision"]["kind"] == decision


def test_a_decision_outside_the_list_or_without_a_reason_is_refused(
    client: TestClient, run_id: str
) -> None:
    issue = client.post(f"/api/runs/{run_id}/issues", json=ISSUE).json()
    url = f"/api/issues/{issue['id']}/decision"

    bad = (
        {"kind": "ignore", "reason": "Why"},
        {"kind": "fix_now", "reason": ""},
        {"kind": "fix_now", "reason": "  \n "},
        {"kind": "fix_now"},
    )

    assert [client.put(url, json=body).status_code for body in bad] == [422] * len(bad)
    assert client.get(f"/api/runs/{run_id}/issues").json()[0]["decision"] is None


def test_a_usefulness_that_is_not_a_boolean_is_refused_and_keeps_the_earlier_decision(
    client: TestClient, run_id: str
) -> None:
    issue = client.post(f"/api/runs/{run_id}/issues", json=ISSUE).json()
    url = f"/api/issues/{issue['id']}/decision"
    first = client.put(url, json={"kind": "deferred", "reason": "Later", "useful": False})

    refused = client.put(url, json={"kind": "fix_now", "reason": "Now", "useful": "yes"})

    assert refused.status_code == 422
    (kept,) = client.get(f"/api/runs/{run_id}/issues").json()
    assert kept["decision"] == first.json()["decision"]


def test_deciding_again_replaces_the_whole_decision(client: TestClient, run_id: str) -> None:
    issue = client.post(f"/api/runs/{run_id}/issues", json=ISSUE).json()
    url = f"/api/issues/{issue['id']}/decision"
    client.put(url, json={"kind": "deferred", "reason": "Later", "useful": True})

    again = client.put(url, json={"kind": "fix_now", "reason": "Now"})

    assert again.json()["decision"] == {"kind": "fix_now", "reason": "Now", "useful": None}


def test_a_malformed_issue_is_refused(client: TestClient, run_id: str) -> None:
    url = f"/api/runs/{run_id}/issues"
    bad = (
        {**ISSUE, "priority": "P5"},
        {**ISSUE, "title": ""},
        {**ISSUE, "title": "   "},
        {**ISSUE, "process_cause": " "},
        {**ISSUE, "tags": ["x" * 51]},
        {**ISSUE, "source": "check"},
    )

    assert [client.post(url, json=body).status_code for body in bad] == [422] * len(bad)
    assert client.get(url).json() == []


def test_an_unknown_run_or_issue_is_not_found(client: TestClient) -> None:
    missing = uuid4()

    assert client.get(f"/api/runs/{missing}/issues").status_code == 404
    assert client.post(f"/api/runs/{missing}/issues", json=ISSUE).status_code == 404
    decision = {"kind": "fix_now", "reason": "Why"}
    assert client.put(f"/api/issues/{missing}/decision", json=decision).status_code == 404


def test_a_session_started_alone_has_no_issues_to_list_or_add(client: TestClient) -> None:
    project = client.get("/api/projects").json()[0]["id"]
    body = {"project_id": project, "provider": "claude", "agent": "coder", "prompt": "Finish"}
    session = client.post("/api/sessions", json={**body, "title": "Alone"}).json()["id"]

    assert client.get(f"/api/runs/{session}/issues").status_code == 404
    assert client.post(f"/api/runs/{session}/issues", json=ISSUE).status_code == 404
