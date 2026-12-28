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
    NpmStart,
    UpdateService,
    print_kinds_since,
)

__all__ = ["NpmStart", "install", "print_kinds_since"]


def install(
    app: FastAPI,
    code: CodeRepository | None,
    clock: ClockPort,
    npm_start: NpmStart,
) -> UpdateService:
    service = UpdateService(code, clock, npm_start)
    app.include_router(build_updates_router(service))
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
    return service
