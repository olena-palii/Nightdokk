from fastapi import APIRouter, Depends

from nightdokk.api.errors import http_errors
from nightdokk.core.ports import UpdateCommandError, VcsError
from nightdokk.features.installation.models import Installation
from nightdokk.features.installation.service import InstallationService, UpdateRefusedError
from nightdokk.features.remote_access.api import known_visitor


def build_installation_router(service: InstallationService) -> APIRouter:
    router = APIRouter(prefix="/api/updates/installation", tags=["updates"])

    @router.get("")
    def installation_status() -> Installation:
        with http_errors((UpdateCommandError, 503), (VcsError, 503)):
            return service.status()

    @router.post("", status_code=202, dependencies=[Depends(known_visitor)])
    def install_newest_version() -> Installation:
        with http_errors((UpdateRefusedError, 409), (UpdateCommandError, 503), (VcsError, 503)):
            return service.start()

    return router
