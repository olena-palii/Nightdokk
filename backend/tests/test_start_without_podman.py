import json
import subprocess
from dataclasses import dataclass
from datetime import timedelta
from functools import partial
from pathlib import Path
from threading import Event
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk import bootstrap
from nightdokk.adapters.podman import (
    INSTANCE_LABEL,
    NODE_LABEL,
    SESSION_LABEL,
    LocalPodmanNode,
)
from nightdokk.adapters.podman_commands import PodmanCommands, answers_within, run_within
from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import Session, SessionStop, StopKind
from nightdokk.core.ports import ContainerInfo, ExecutionNodePort
from nightdokk.core.state_machine import SessionState
from support import GIT, session_repositories

REFUSES = "echo 'Cannot connect to Podman' >&2; exit 125"
HANGS = "exec sleep 600"
WAIT = 3


@dataclass
class Dock:
    folder: Path
    clock: FakeClock

    def app(self, execution: ExecutionNodePort) -> FastAPI:
        return build_app(
            flags=FeatureFlags(),
            database=DatabaseFiles(self.folder / "dock.db"),
            git_binary=Path(GIT),
            runtime=SessionRuntime(
                connection=FakeConnection(),
                execution=execution,
                providers={"codex": FakeProvider()},
                storage=SessionStorage(
                    self.folder / "sessions", self.folder / "artifacts", 100, 4096
                ),
                image="test-image",
                clock=self.clock,
                home=self.folder / "repo",
            ),
        )

    def store(self, *sessions: Session) -> None:
        database = Database(self.folder / "dock.db")
        for session in sessions:
            session_repositories(database).sessions.create_session(session, ())
        database.close()


def _states(client: TestClient) -> dict[str, str]:
    return {found["id"]: found["state"] for found in client.get("/api/sessions").json()}


@pytest.fixture
def dock(tmp_path: Path) -> Dock:
    subprocess.run([GIT, "init", "-b", "main", tmp_path / "repo"], check=True, capture_output=True)
    return Dock(tmp_path, FakeClock())


def _sessions(dock: Dock) -> tuple[Session, Session, Session]:
    before = FakeExecutionNode()
    before.lines = ["id\n", "wait\n"]
    with TestClient(dock.app(before)) as client:
        (project,) = client.get("/api/projects").json()
        body = {
            "project_id": project["id"],
            "title": "Session",
            "provider": "codex",
            "agent": "coder",
            "prompt": "Run tests",
        }
        created = client.post("/api/sessions", json=body)
        assert created.status_code == 201, created.text
        with client.stream("GET", f"/api/sessions/{created.json()['id']}/events/stream") as events:
            assert any("waiting_input" in line for line in events.iter_lines())
        waiting = Session.model_validate_json(
            client.get(f"/api/sessions/{created.json()['id']}").content
        )

    def working(state: SessionState, container: str | None) -> Session:
        identifier = uuid4()
        for folder in ("sessions", "artifacts"):
            (dock.folder / folder / str(identifier)).mkdir()
        return Session(
            id=identifier,
            node_id=waiting.node_id,
            project_id=waiting.project_id,
            snapshot_id=waiting.snapshot_id,
            title="Session",
            provider="codex",
            agent="coder",
            mode="autonomous",
            source_ref="main",
            branch_name=f"nightdokk/{identifier}",
            state=state,
            container_id=container,
            created_at=waiting.created_at,
            updated_at=waiting.updated_at,
        )

    lost = working(SessionState.RUNNING, "lost")
    kept = working(SessionState.PROVISIONING, None)
    dock.store(lost, kept)
    return waiting, lost, kept


def _stopped(dock: Dock, like: Session) -> Session:
    identifier = uuid4()
    stopped = like.validated_copy(
        id=identifier,
        branch_name=f"nightdokk/{identifier}",
        state=SessionState.FAILED,
        container_id=None,
        stop=SessionStop(number=1, kind=StopKind.SIGN_IN),
        stop_count=1,
    )
    dock.store(stopped)
    return stopped


def _listed(session: Session, instance: UUID) -> str:
    labels = {
        SESSION_LABEL: str(session.id),
        NODE_LABEL: str(session.node_id),
        INSTANCE_LABEL: str(instance),
    }
    return json.dumps([{"Id": "kept", "State": "exited", "ExitCode": 0, "Labels": labels}])


@pytest.mark.parametrize("outage", [REFUSES, HANGS], ids=["refuses", "hangs"])
def test_nightdokk_starts_without_podman_and_recovers_when_it_answers(
    dock: Dock, outage: str
) -> None:
    waiting, lost, kept = _sessions(dock)
    binary, instance = dock.folder / "podman", uuid4()

    def podman_is(script: str) -> None:
        new = binary.with_name("podman.new")
        new.write_text(f"#!/bin/sh\n{script}\n", encoding="utf-8")
        new.chmod(0o755)
        new.replace(binary)

    podman_is(outage)
    commands = PodmanCommands(run=partial(run_within, WAIT), answers=partial(answers_within, WAIT))
    node = LocalPodmanNode(binary, instance, commands=commands)

    with TestClient(dock.app(node)) as client:
        assert client.get("/api/health").status_code == 200
        before = _states(client)
        assert before == {
            str(waiting.id): "waiting_input",
            str(lost.id): "running",
            str(kept.id): "provisioning",
        }
        runs = client.get("/api/runs").json()
        waits = {
            run["id"]
            for run in runs
            if run["reason"] and run["reason"]["kind"] == "node_unavailable"
        }
        assert waits == {str(lost.id), str(kept.id)}
        answer = {"question": str(waiting.question_id), "text": "this file"}
        reply = client.post(f"/api/sessions/{waiting.id}/reply", data=answer)
        assert reply.status_code == 503
        assert _states(client) == before

        answers = dock.folder / "containers.json"
        answers.write_text(_listed(kept, instance), encoding="utf-8")
        podman_is(
            f'case "$1" in ps) cat "{answers}";; logs) printf "id\\ndone\\n";; *) echo "[]";; esac'
        )
        dock.clock.offset += timedelta(seconds=10)
        for session, end in ((lost, "failed"), (kept, "completed")):
            with client.stream("GET", f"/api/sessions/{session.id}/events/stream") as events:
                assert any(end in line for line in events.iter_lines())
        after = client.get(f"/api/sessions/{lost.id}").json()
        assert after["error_message"] == "Managed container is missing"
        assert _states(client) == {
            str(waiting.id): "waiting_input",
            str(lost.id): "failed",
            str(kept.id): "completed",
        }


def test_a_cancel_sent_without_podman_is_carried_out_after_the_next_start(dock: Dock) -> None:
    sessions = _sessions(dock)
    node = FakeExecutionNode()
    node.available = False
    with TestClient(dock.app(node)) as client:
        before = _states(client)
        for session in sessions:
            accepted = client.post(f"/api/sessions/{session.id}/cancel")
            assert accepted.status_code == 200, accepted.text
            assert accepted.json()["cancelling"] is True
            run = client.get(f"/api/runs/{session.id}").json()
            assert run["reason"] == {"kind": "cancelling"}
        assert _states(client) == before

    node.available = True
    with TestClient(dock.app(node)) as client:
        for session in sessions:
            with client.stream("GET", f"/api/sessions/{session.id}/events/stream") as events:
                seen = list(events.iter_lines())
            assert any("cancelled" in line for line in seen), seen
        assert set(_states(client).values()) == {"cancelled"}


def test_a_stop_can_be_acknowledged_only_after_the_recovery(dock: Dock) -> None:
    _, lost, _ = _sessions(dock)
    stopped = _stopped(dock, lost)
    node = FakeExecutionNode()
    node.available = False
    url = f"/api/sessions/{stopped.id}"

    with TestClient(dock.app(node)) as client:
        refused = client.post(f"{url}/stop/acknowledge", json={"number": 1})
        assert refused.status_code == 503
        assert client.get(url).json()["stop"]["acknowledged"] is False

    node.available = True
    with TestClient(dock.app(node)) as client:
        node.available = False
        accepted = client.post(f"{url}/stop/acknowledge", json={"number": 1})
        assert accepted.status_code == 200, accepted.text
        assert client.get(url).json()["stop"]["acknowledged"] is True


class ListingNode(FakeExecutionNode):
    def __init__(self) -> None:
        super().__init__()
        self.go_on = Event()

    def list_managed_containers(self) -> list[ContainerInfo]:
        self.go_on.wait(30)
        return super().list_managed_containers()


def test_the_api_starts_while_the_recovery_still_waits_for_podman(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, lost, _ = _sessions(dock)
    node = ListingNode()
    monkeypatch.setattr(bootstrap, "_FIRST_RECOVERY_SECONDS", 0.1)

    with TestClient(dock.app(node)) as client:
        try:
            assert client.get("/api/health").status_code == 200
            assert _states(client)[str(lost.id)] == "running"
            run = client.get(f"/api/runs/{lost.id}").json()
            assert run["reason"]["kind"] == "node_unavailable"
        finally:
            node.go_on.set()
        with client.stream("GET", f"/api/sessions/{lost.id}/events/stream") as events:
            assert any("failed" in line for line in events.iter_lines())
