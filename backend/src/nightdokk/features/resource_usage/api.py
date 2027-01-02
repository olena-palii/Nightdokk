from uuid import UUID

from fastapi import APIRouter, HTTPException

from nightdokk.features.resource_usage.models import RunResources
from nightdokk.features.resource_usage.service import ResourceUsage


def build_resource_usage_router(usage: ResourceUsage) -> APIRouter:
    router = APIRouter(prefix="/api/runs", tags=["runs"])

    @router.get("/{run_id}/resources")
    def run_resources(run_id: UUID) -> RunResources:
        resources = usage.of_run(run_id)
        if resources is None:
            raise HTTPException(404, "Run not found")
        return resources

    return router
