from fastapi import FastAPI

from nightdokk.features.update_installation.api import build_updates_router
from nightdokk.features.update_installation.service import (
    InstallationService,
    SessionImage,
    UpdateCommand,
)

__all__ = ["InstallationService", "SessionImage", "UpdateCommand", "install"]


def install(app: FastAPI, service: InstallationService) -> None:
    app.include_router(build_updates_router(service))
