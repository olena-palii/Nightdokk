from collections.abc import Callable

from fastapi import FastAPI

from nightdokk.features.installation.api import build_installation_router
from nightdokk.features.installation.service import (
    InstallationService,
    UpdateCommand,
    VersionReader,
)


def install(
    app: FastAPI,
    command: UpdateCommand | None,
    commit_of_folder: Callable[[], str] | None,
    version: VersionReader,
) -> None:
    app.include_router(
        build_installation_router(InstallationService(command, commit_of_folder, version))
    )
