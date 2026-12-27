from fastapi import FastAPI

from nightdokk.core.ports import ClockPort
from nightdokk.features.update_installation.api import build_updates_router
from nightdokk.features.update_installation.service import (
    InstallationService,
    UpdateCommand,
    VersionSource,
)


def install(
    app: FastAPI,
    command: UpdateCommand | None,
    versions: VersionSource,
    clock: ClockPort,
) -> None:
    app.include_router(build_updates_router(InstallationService(command, versions, clock)))
