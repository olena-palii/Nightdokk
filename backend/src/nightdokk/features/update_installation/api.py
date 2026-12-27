from fastapi import APIRouter, Depends

from nightdokk.api.errors import http_errors
from nightdokk.core.ports import UpdateCommandError
from nightdokk.features.remote_access.api import known_visitor
from nightdokk.features.update_installation.models import UpdateStatus
from nightdokk.features.update_installation.service import InstallationService, UpdateRefusedError


def build_updates_router(service: InstallationService) -> APIRouter:
    router = APIRouter(prefix="/api/updates", tags=["updates"])

    @router.get("")
    def update_status() -> UpdateStatus:
        return service.status()

    @router.post("/installation", status_code=202, dependencies=[Depends(known_visitor)])
    def install_newest_version() -> UpdateStatus:
        with http_errors((UpdateRefusedError, 409), (UpdateCommandError, 503)):
            return service.start()

    return router
