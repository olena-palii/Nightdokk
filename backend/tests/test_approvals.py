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
from nightdokk.adapters.yaml_loader import load_orchestrator_yaml
from nightdokk.api.orchestrators import OrchestratorApi, build_orchestrators_router
from nightdokk.api.runs import build_runs_router
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.orchestrator_requests import WorkflowRequests
from nightdokk.app.run_starts import RunStarter
from nightdokk.app.runs import RunService
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import OrchestratorRun, Session
from nightdokk.core.ports import ContainerSpec
from support import Lifecycle
from test_orchestrator_runner import DirectRun, LoggingNode, start_direct_run

PIPELINE = """\
version: 1
name: gated
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: plan
    agent: planner
    prompt: Plan it.
    human_gate: true
    on_success: implement
    max_retries: 2
  - id: implement
    agent: coder
    prompt: Implement it.
    human_gate: true
    on_success: verify
    on_failure: plan
  - id: verify
    agent: reviewer
    prompt: Verify it.
"""

NOT_CURRENT = "The run is waiting for the approval of another step"
NOT_WAITING = "Orchestrator run is not waiting for approval"


class GateNode(LoggingNode):
    checked = False
    refuses_starts = False

    def __init__(self) -> None:
        super().__init__()
        self.answers: list[bool] = []
        self.pause: tuple[Event, Event] | None = None

    def start_container(self, spec: ContainerSpec) -> str:
        if self.refuses_starts:
            raise RuntimeError("podman refused the container")
        return super().start_container(spec)

    def is_available(self) -> bool:
        if self.pause is not None:
            (reached, go_on), self.pause = self.pause, None
            reached.set()
            go_on.wait(0.5)
        return self.answers.pop(0) if self.answers else super().is_available()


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
        return self.client.post(f"/api/orchestrators/{self.direct.run.id}/approve", json=shown)

    def steps(self) -> list[str]:
        links = [s.orchestrator for s in self.direct.runs.step_sessions(self.direct.run.id)]
        return [link.step_id for link in links if link is not None]


@pytest.fixture
def gated(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Gated:
    node, database = GateNode(), stored_session[0]
    direct = start_direct_run(lifecycle[0], stored_session, node, PIPELINE)
    runs = RunService(
        SqliteRunRepository(database),
        SqliteSessionRepository(database),
        SqliteTokenUsageRepository(database),
        NodeWatch(node),
    )
    starter = RunStarter(direct.runner, SqliteProjectRepository(database), Path("/no-home"))
    app = FastAPI()
    workflows = WorkflowRequests(direct.runner, load_orchestrator_yaml)
    flags = FeatureFlags(yaml_orchestrator=True)
    app.include_router(build_orchestrators_router(OrchestratorApi(workflows, flags)))
    app.include_router(build_runs_router(runs, starter, workflows))
    return Gated(direct, node, TestClient(app, raise_server_exceptions=False), database)


def _refused(response: Response) -> tuple[int, str]:
    return response.status_code, response.json()["detail"]


def test_a_late_copy_of_an_approval_does_not_approve_the_next_step(gated: Gated) -> None:
    assert gated.shown() is None
    gated.finish_step()
    plan = gated.shown()
    assert gated.approve(plan).status_code == 200
    assert gated.shown() is None
    gated.finish_step()

    assert _refused(gated.approve(plan)) == (409, NOT_CURRENT)

    waiting = gated.run()
    assert (waiting["state"], waiting["current_step_id"]) == ("waiting_input", "implement")
    assert gated.steps() == ["plan", "implement"]
    assert gated.approve(waiting["approval"]).status_code == 200
    assert gated.steps() == ["plan", "implement", "verify"]


def test_an_approval_does_not_count_when_the_same_step_has_run_again(gated: Gated) -> None:
    gated.finish_step()
    first_plan = gated.shown()
    assert gated.approve(first_plan).status_code == 200
    gated.finish_step("signed out")
    gated.finish_step()
    waiting = gated.run()
    assert (waiting["state"], waiting["current_step_id"]) == ("waiting_input", "plan")
    assert gated.steps() == ["plan", "implement", "plan"]

    assert _refused(gated.approve(first_plan)) == (409, NOT_CURRENT)

    assert gated.steps() == ["plan", "implement", "plan"]
    assert gated.approve(gated.shown()).status_code == 200
    assert gated.steps() == ["plan", "implement", "plan", "implement"]


def test_a_repeated_approval_is_refused_while_the_next_step_works(gated: Gated) -> None:
    gated.finish_step()
    plan = gated.shown()
    assert gated.approve(plan).status_code == 200

    assert _refused(gated.approve(plan)) == (409, NOT_WAITING)

    assert gated.steps() == ["plan", "implement"]


def test_two_copies_that_arrive_together_start_one_step(gated: Gated) -> None:
    gated.finish_step()
    plan = gated.shown()
    reached, second_answered = Event(), Event()
    gated.node.pause = (reached, second_answered)

    with ThreadPoolExecutor(2) as pool:
        first = pool.submit(gated.approve, plan)
        assert reached.wait(10)
        second = pool.submit(gated.approve, plan)
        second.add_done_callback(lambda _: second_answered.set())
        statuses = [first.result().status_code, second.result().status_code]

    assert statuses == [200, 409]
    assert gated.steps() == ["plan", "implement"]


def test_a_tick_during_an_approval_does_not_ask_for_it_again(gated: Gated) -> None:
    gated.finish_step()
    plan = gated.shown()
    saved, ticked = Event(), Event()
    update = SqliteOrchestratorRepository.update_run

    def pause_after_the_write(runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
        update(runs, run)
        if not saved.is_set():
            saved.set()
            ticked.wait(0.5)

    with pytest.MonkeyPatch.context() as patch, ThreadPoolExecutor(2) as pool:
        patch.setattr(SqliteOrchestratorRepository, "update_run", pause_after_the_write)
        approved = pool.submit(gated.approve, plan)
        assert saved.wait(10)
        tick = pool.submit(gated.direct.runner.tick)
        tick.add_done_callback(lambda _: ticked.set())
        assert approved.result().status_code == 200
        tick.result()

    assert (gated.run()["state"], gated.shown()) == ("running", None)
    assert gated.steps() == ["plan", "implement"]


@pytest.mark.parametrize(
    "body", [None, {}, {"session_id": None}, {"session_id": "plan"}, {"step_id": "plan"}]
)
def test_an_approval_that_names_no_attempt_is_invalid(gated: Gated, body: object) -> None:
    gated.finish_step()

    assert gated.approve(body).status_code == 422

    assert gated.run()["state"] == "waiting_input"
    assert gated.steps() == ["plan"]


def test_an_approval_of_an_unknown_attempt_is_refused(gated: Gated) -> None:
    gated.finish_step()

    refused = _refused(gated.approve({"session_id": str(uuid4())}))

    assert refused == (409, NOT_CURRENT)
    assert gated.steps() == ["plan"]


def test_an_approval_that_podman_stops_can_be_sent_again(gated: Gated) -> None:
    gated.finish_step()
    plan = gated.shown()
    gated.node.answers = [True, False]

    refused = _refused(gated.approve(plan))

    assert refused == (409, "The run could not move on yet, so approve the step again")
    assert gated.shown() == plan
    assert gated.steps() == ["plan"]
    assert gated.approve(plan).status_code == 200
    assert gated.steps() == ["plan", "implement"]


def test_an_approval_whose_next_step_cannot_start_fails_the_run_once(gated: Gated) -> None:
    gated.finish_step()
    plan = gated.shown()
    gated.node.refuses_starts = True

    assert gated.approve(plan).status_code == 500

    failed = gated.run()
    assert (failed["state"], failed["approval"]) == ("failed", None)
    gated.node.refuses_starts = False
    assert _refused(gated.approve(plan)) == (409, NOT_WAITING)
    assert gated.steps() == ["plan", "implement"]


def test_a_cut_off_approval_is_asked_again_for_the_same_attempt(gated: Gated) -> None:
    gated.finish_step()
    plan = gated.shown()
    update = SqliteOrchestratorRepository.update_run

    def cut_off(runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
        update(runs, run)
        raise OSError("cut off after the write")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(SqliteOrchestratorRepository, "update_run", cut_off)
        assert gated.approve(plan).status_code == 500
    assert gated.shown() is None

    gated.direct.runner.tick()

    assert gated.shown() == plan
    assert gated.approve(plan).status_code == 200
    assert gated.steps() == ["plan", "implement"]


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
    assert gated.steps() == ["plan"]
