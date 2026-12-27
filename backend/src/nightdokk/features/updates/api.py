from fastapi import APIRouter, Depends

from nightdokk.api.errors import http_errors
from nightdokk.core.ports import UpdateCommandError, VcsError
from nightdokk.features.remote_access.api import known_visitor
from nightdokk.features.updates.models import Installation, UpdateStatus
from nightdokk.features.updates.service import (
    InstallationService,
    UpdateRefusedError,
    UpdateService,
)


def build_updates_router(service: UpdateService, installation: InstallationService) -> APIRouter:
    router = APIRouter(prefix="/api/updates", tags=["updates"])

    @router.get("")
    def update_status() -> UpdateStatus:
        return service.status()

    @router.get("/installation")
    def installation_status() -> Installation:
        with http_errors((UpdateCommandError, 503), (VcsError, 503)):
            return installation.status()

    @router.post("/installation", status_code=202, dependencies=[Depends(known_visitor)])
    def install_newest_version() -> Installation:
        with http_errors((UpdateRefusedError, 409), (UpdateCommandError, 503), (VcsError, 503)):
            return installation.start()

    return router
