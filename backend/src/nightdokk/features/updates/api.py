from fastapi import APIRouter

from nightdokk.features.updates.models import UpdateStatus
from nightdokk.features.updates.service import UpdateService


def build_updates_router(service: UpdateService) -> APIRouter:
    router = APIRouter(prefix="/api/updates", tags=["updates"])

    @router.get("")
    def update_status() -> UpdateStatus:
        return service.status()

    return router
