from fastapi import FastAPI

from nightdokk.features.installation.api import build_installation_router
from nightdokk.features.installation.service import (
    InstallationService,
    RunningVersion,
    UpdateCommand,
)

__all__ = ["RunningVersion", "UpdateCommand", "install"]


def install(app: FastAPI, command: UpdateCommand | None, running: RunningVersion) -> None:
    app.include_router(build_installation_router(InstallationService(command, running)))
