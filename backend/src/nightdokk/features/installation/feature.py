from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI

from nightdokk.features.installation.api import build_installation_router
from nightdokk.features.installation.service import (
    InstallationService,
    InstalledCode,
    RunningVersion,
    UpdateCommand,
)

__all__ = ["RunningVersion", "UpdateCommand", "install"]


def install(
    app: FastAPI,
    command: UpdateCommand | None,
    running: RunningVersion,
    code_in: Callable[[Path], InstalledCode],
) -> None:
    app.include_router(build_installation_router(InstallationService(command, running, code_in)))
