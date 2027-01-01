from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field

from nightdokk.api.errors import UNAVAILABLE, http_errors
from nightdokk.app.orchestrator_requests import WorkflowRequests
from nightdokk.app.run_starts import RunStarter
from nightdokk.app.runs import RunService
from nightdokk.core.run_query import RunQuery
from nightdokk.core.run_start import MAX_TASK
from nightdokk.core.runs import Run, SessionRun

DEFAULT_RUNS = 50
MAX_RUNS = 500


class WantedRuns(BaseModel):
    project_id: UUID | None = None
    before: UUID | None = None
    kind: Literal["session", "workflow"] | None = None
    limit: int = Field(default=DEFAULT_RUNS, ge=1, le=MAX_RUNS)
    asking: bool = False


class StartRun(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task: str = Field(min_length=1, max_length=MAX_TASK)
    tags: list[str] = Field(default_factory=list)
    key: UUID | None = None


class ApproveRun(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: UUID


def build_runs_router(
    service: RunService, starter: RunStarter, workflows: WorkflowRequests
) -> APIRouter:
    router = APIRouter(prefix="/api/runs", tags=["runs"])

    @router.get("")
    def list_runs(wanted: Annotated[WantedRuns, Query()]) -> list[Run]:
        with http_errors((LookupError, 404)):
            return service.list_runs(RunQuery(**dict(wanted)))

    @router.post("", status_code=201)
    def start_run(body: StartRun) -> Run:
        with http_errors((ValueError, 422), (LookupError, 409), (UNAVAILABLE, 503)):
            return service.get_run(starter.start(body.task, body.tags, body.key).id)

    @router.get("/{run_id}")
    def get_run(run_id: UUID) -> Run:
        with http_errors((LookupError, 404)):
            return service.get_run(run_id)

    @router.post("/{run_id}/approve")
    def approve_run(run_id: UUID, body: ApproveRun) -> Run:
        with http_errors((LookupError, 404), (ValueError, 409), (UNAVAILABLE, 503)):
            workflows.approve(run_id, body.session_id)
            return service.get_run(run_id)

    @router.post("/{run_id}/cancel")
    def cancel_run(run_id: UUID) -> Run:
        with http_errors((LookupError, 404), (ValueError, 409)):
            if isinstance(service.get_run(run_id), SessionRun):
                raise ValueError("Cancel a single session with POST /api/sessions/{id}/cancel")
            workflows.cancel(run_id)
            return service.get_run(run_id)

    return router
