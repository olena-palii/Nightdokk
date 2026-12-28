from fastapi import APIRouter, Depends, HTTPException, status

from nightdokk.features.remote_access.api import known_visitor
from nightdokk.features.updates.models import UpdateStatus
from nightdokk.features.updates.service import CheckStoppedError, UpdateService


def build_updates_router(service: UpdateService) -> APIRouter:
    router = APIRouter(prefix="/api/updates", tags=["updates"])

    @router.get("")
    def update_status() -> UpdateStatus:
        return service.status()

    @router.post("/check", dependencies=[Depends(known_visitor)])
    def check_for_updates() -> UpdateStatus:
        try:
            return service.check_now()
        except CheckStoppedError as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc

    return router
