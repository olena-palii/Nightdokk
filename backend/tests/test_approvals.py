import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from threading import Event
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx2 import Response

from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.api.runs import build_runs_router
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.run_starts import RunStarter
from nightdokk.app.runs import RunService
from nightdokk.core.models import OrchestratorRun, Session
from nightdokk.core.run_capacity import MAX_WORKING_RUNS
from support import Lifecycle
from test_orchestrator_runner import GATED, DirectRun, LoggingNode, start_direct_run

NOT_CURRENT = "The run moved on, and newer work waits for your review"
NOT_WAITING = "Orchestrator run is not waiting for approval"


class GateNode(LoggingNode):
    checked = False

    def __init__(self) -> None:
        super().__init__()
        self.pause: tuple[Event, Event] | None = None

    def is_available(self) -> bool:
        if self.pause is not None:
            (reached, go_on), self.pause = self.pause, None
            reached.set()
            go_on.wait(0.5)
        return super().is_available()


@dataclass(frozen=True)
class Gated:
    direct: DirectRun
    node: GateNode
    client: TestClient
    database: Database

    def finish_step(self, line: str = "done") -> None:
        self.node.lines = [line]
        self.direct.service.consume_logs(self.direct.runs.step_sessions(self.direct.run.id)[-1].id)
        self.direct.runner.tick()

    def run(self) -> dict[str, object]:
        return self.client.get(f"/api/runs/{self.direct.run.id}").json()

    def shown(self) -> object:
        return self.run()["approval"]

    def approve(self, shown: object) -> Response:
        return self.client.post(f"/api/runs/{self.direct.run.id}/approve", json=shown)

    def agents(self) -> int:
        return len(self.direct.runs.step_sessions(self.direct.run.id))


@pytest.fixture
def gated(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Gated:
    node, database = GateNode(), stored_session[0]
    direct = start_direct_run(lifecycle[0], stored_session, node, GATED)
    runs = RunService(
        SqliteRunRepository(database),
        SqliteSessionRepository(database),
        SqliteTokenUsageRepository(database),
        NodeWatch(node),
    )
    starter = RunStarter(direct.runner, SqliteProjectRepository(database), Path("/no-home"))
    app = FastAPI()
    app.include_router(build_runs_router(runs, starter, direct.runner))
    return Gated(direct, node, TestClient(app, raise_server_exceptions=False), database)


def _refused(response: Response) -> tuple[int, str]:
    return response.status_code, response.json()["detail"]


def test_an_approval_completes_the_run_and_a_repeated_one_is_refused(gated: Gated) -> None:
    assert gated.shown() is None
    gated.finish_step()
    shown = gated.shown()

    approved = gated.approve(shown)

    assert (approved.status_code, approved.json()["state"]) == (200, "completed")
    assert gated.shown() is None
    assert _refused(gated.approve(shown)) == (409, NOT_WAITING)
    assert gated.agents() == 1


def test_two_copies_that_arrive_together_complete_the_run_once(gated: Gated) -> None:
    gated.finish_step()
    shown = gated.shown()
    reached, second_answered = Event(), Event()
    gated.node.pause = (reached, second_answered)

    with ThreadPoolExecutor(2) as pool:
        first = pool.submit(gated.approve, shown)
        assert reached.wait(10)
        second = pool.submit(gated.approve, shown)
        second.add_done_callback(lambda _: second_answered.set())
        statuses = [first.result().status_code, second.result().status_code]

    assert statuses == [200, 409]
    assert gated.agents() == 1


def test_a_tick_during_an_approval_does_not_ask_for_it_again(gated: Gated) -> None:
    gated.finish_step()
    shown = gated.shown()
    saved, ticked = Event(), Event()
    update = SqliteOrchestratorRepository.update_run

    def pause_after_the_write(runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
        update(runs, run)
        if not saved.is_set():
            saved.set()
            ticked.wait(0.5)

    with pytest.MonkeyPatch.context() as patch, ThreadPoolExecutor(2) as pool:
        patch.setattr(SqliteOrchestratorRepository, "update_run", pause_after_the_write)
        approved = pool.submit(gated.approve, shown)
        assert saved.wait(10)
        tick = pool.submit(gated.direct.runner.tick)
        tick.add_done_callback(lambda _: ticked.set())
        assert approved.result().status_code == 200
        tick.result()

    assert (gated.run()["state"], gated.shown()) == ("completed", None)
    assert gated.agents() == 1


@pytest.mark.parametrize(
    "body", [None, {}, {"session_id": None}, {"session_id": "plan"}, {"step_id": "plan"}]
)
def test_an_approval_that_names_no_attempt_is_invalid(gated: Gated, body: object) -> None:
    gated.finish_step()

    assert gated.approve(body).status_code == 422

    assert gated.run()["state"] == "waiting_input"
    assert gated.agents() == 1


def test_an_approval_of_an_unknown_attempt_is_refused(gated: Gated) -> None:
    gated.finish_step()

    refused = _refused(gated.approve({"session_id": str(uuid4())}))

    assert refused == (409, NOT_CURRENT)
    assert gated.agents() == 1


@pytest.mark.parametrize("saved", [True, False])
def test_a_cut_off_approval_changes_nothing_and_can_be_sent_again(
    gated: Gated, *, saved: bool
) -> None:
    gated.finish_step()
    shown = gated.shown()
    update = SqliteOrchestratorRepository.update_run

    def cut_off(runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
        if saved:
            update(runs, run)
        raise OSError("cut off")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(SqliteOrchestratorRepository, "update_run", cut_off)
        assert gated.approve(shown).status_code == 500
    gated.direct.runner.tick()

    assert gated.shown() == shown
    assert gated.approve(shown).json()["state"] == "completed"


def test_an_approval_of_a_run_whose_profile_cannot_be_read_fails_the_run(gated: Gated) -> None:
    gated.finish_step()
    with gated.database.write() as conn:
        conn.execute("UPDATE config_snapshots SET payload_json = '{}'")

    approved = gated.approve(gated.shown())

    assert (approved.status_code, approved.json()["state"]) == (200, "failed")
    failed = gated.run()
    assert (failed["state"], failed["approval"]) == ("failed", None)
    assert failed["reason"] == {
        "kind": "profile_unreadable",
        "error": "sha256 does not match payload_json digest",
    }
    assert gated.agents() == 1


def _graph(*steps: dict[str, object]) -> str:
    return json.dumps(
        {
            "version": 1,
            "name": "build",
            "description": "",
            "defaults": {"provider": "codex", "mode": "autonomous", "max_retries": 0},
            "steps": [{"agent": "coder", "prompt": "Implement it.", **step} for step in steps],
        }
    )


OLD_LAST = _graph({"id": "implement", "human_gate": True, "on_success": "done"})
OLD_MIDDLE = _graph(
    {"id": "implement", "human_gate": True, "on_success": "verify"}, {"id": "verify"}
)


def _store_as_before_the_update(gated: Gated, payload: str) -> None:
    with gated.database.write() as conn:
        conn.execute(
            "UPDATE config_snapshots SET payload_json = ?, sha256 = ? WHERE id = ?",
            (
                payload,
                hashlib.sha256(payload.encode()).hexdigest(),
                str(gated.direct.run.snapshot_id),
            ),
        )


def test_a_run_that_waited_during_the_update_can_still_be_approved(gated: Gated) -> None:
    gated.finish_step()
    _store_as_before_the_update(gated, OLD_LAST)

    assert gated.approve(gated.shown()).json()["state"] == "completed"


def test_a_run_that_worked_during_the_update_still_waits_for_approval(gated: Gated) -> None:
    _store_as_before_the_update(gated, OLD_LAST)

    gated.finish_step()

    assert gated.run()["state"] == "waiting_input"


def test_an_older_workflow_with_more_steps_to_go_fails_and_says_why(gated: Gated) -> None:
    gated.finish_step()
    _store_as_before_the_update(gated, OLD_MIDDLE)

    assert gated.approve(gated.shown()).json()["state"] == "failed"

    reason = gated.run()["reason"]
    assert isinstance(reason, dict)
    assert reason["kind"] == "profile_unreadable"
    assert "no longer runs workflows of several steps" in reason["error"]


@pytest.mark.parametrize("needs_approval", [True, False])
def test_an_update_between_two_steps_does_not_skip_the_last_one(
    gated: Gated, needs_approval: bool
) -> None:
    last: dict[str, object] = {"id": "implement", "human_gate": needs_approval}
    _store_as_before_the_update(gated, _graph({"id": "plan", "on_success": "implement"}, last))
    with gated.database.write() as conn:
        conn.execute("UPDATE sessions SET orchestrator_step_id = 'plan'")
    assert gated.run()["current_step_id"] == "implement"

    gated.finish_step()

    run = gated.run()
    assert (run["state"], run["approval"]) == ("failed", None)
    reason = run["reason"]
    assert isinstance(reason, dict)
    assert reason["kind"] == "profile_unreadable"
    assert "Step 'plan' is followed by another step" in reason["error"]


def test_a_run_queued_before_the_update_with_a_source_starts_from_it(gated: Gated) -> None:
    for _ in range(MAX_WORKING_RUNS - 1):
        gated.direct.runner.start(GATED, gated.direct.run.project_id)
    queued = gated.direct.runner.start(
        GATED.validated_copy(name="old"), gated.direct.run.project_id
    )
    with gated.database.write() as conn:
        conn.execute(
            "UPDATE orchestrator_runs SET source_ref = 'main' WHERE id = ?", (str(queued.id),)
        )

    gated.finish_step()

    (session,) = gated.direct.runs.step_sessions(queued.id)
    assert session.source_ref == "main"
