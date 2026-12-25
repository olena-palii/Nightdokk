from dataclasses import dataclass
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from nightdokk.api.errors import UNAVAILABLE, http_errors
from nightdokk.app.orchestrator_requests import WorkflowRequests
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import OrchestratorRun


class CreateOrchestratorRun(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: UUID
    yaml: str = Field(min_length=1)
    source_ref: str | None = Field(default=None, min_length=1)


class ApproveStep(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: UUID


@dataclass(frozen=True)
class OrchestratorApi:
    workflows: WorkflowRequests
    flags: FeatureFlags


def build_orchestrators_router(api: OrchestratorApi) -> APIRouter:
    router = APIRouter(prefix="/api/orchestrators", tags=["orchestrators"])
    workflows = api.workflows

    def require_enabled() -> None:
        if not api.flags.yaml_orchestrator:
            raise HTTPException(403, "YAML orchestrators are disabled")

    @router.post("", status_code=201)
    def create_run(body: CreateOrchestratorRun) -> OrchestratorRun:
        require_enabled()
        with http_errors(((ValueError, KeyError), 422), (LookupError, 404), (UNAVAILABLE, 503)):
            return workflows.start(body.yaml, body.project_id, body.source_ref)

    @router.get("/{run_id}")
    def get_run(run_id: UUID) -> OrchestratorRun:
        require_enabled()
        with http_errors((LookupError, 404)):
            return workflows.get_run(run_id)

    @router.post("/{run_id}/approve")
    def approve(run_id: UUID, body: ApproveStep) -> OrchestratorRun:
        require_enabled()
        with http_errors((LookupError, 404), (ValueError, 409), (UNAVAILABLE, 503)):
            return workflows.approve(run_id, body.session_id)

    return router
