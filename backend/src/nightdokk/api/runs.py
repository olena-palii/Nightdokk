from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field

from nightdokk.api.errors import http_errors
from nightdokk.app.run_starts import RunStarter
from nightdokk.app.runs import RunService
from nightdokk.app.stopping import StoppingError
from nightdokk.core.run_start import MAX_TASK
from nightdokk.core.runs import Run

DEFAULT_RUNS = 50
MAX_RUNS = 500


class StartRun(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task: str = Field(min_length=1, max_length=MAX_TASK)
    tags: list[str] = Field(default_factory=list)


def build_runs_router(service: RunService, starter: RunStarter) -> APIRouter:
    router = APIRouter(prefix="/api/runs", tags=["runs"])

    @router.get("")
    def list_runs(
        project_id: UUID | None = None,
        before: UUID | None = None,
        kind: Literal["session", "workflow"] | None = None,
        limit: Annotated[int, Query(ge=1, le=MAX_RUNS)] = DEFAULT_RUNS,
    ) -> list[Run]:
        with http_errors((LookupError, 404)):
            return service.list_runs(limit, project_id, before, kind)

    @router.post("", status_code=201)
    def start_run(body: StartRun) -> Run:
        with http_errors((ValueError, 422), (LookupError, 409), (StoppingError, 503)):
            return service.get_run(starter.start(body.task, body.tags).id)

    @router.get("/{run_id}")
    def get_run(run_id: UUID) -> Run:
        with http_errors((LookupError, 404)):
            return service.get_run(run_id)

    return router
