import asyncio
from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from threading import Thread
from typing import Any

from fastapi import FastAPI

from nightdokk.core.ports import ClockPort
from nightdokk.features.updates.api import build_updates_router
from nightdokk.features.updates.service import (
    CodeRepository,
    InstallationService,
    UpdateCommand,
    UpdateService,
)


def install(
    app: FastAPI, code: CodeRepository | None, clock: ClockPort, command: UpdateCommand | None
) -> None:
    service = UpdateService(code, clock)
    commit_of_folder = None if code is None else code.commit
    installation = InstallationService(command, commit_of_folder, service.status)
    app.include_router(build_updates_router(service, installation))
    started = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(running: FastAPI) -> AsyncGenerator[Mapping[str, Any]]:
        try:
            async with started(running) as state:
                Thread(target=service.keep_checking, daemon=True).start()
                yield state or {}
        finally:
            await asyncio.to_thread(service.stop)

    app.router.lifespan_context = lifespan
