import asyncio
from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager
from threading import Event, Thread
from typing import Any

from fastapi import FastAPI

from nightdokk.core.ports import ClockPort
from nightdokk.features.updates.api import build_updates_router
from nightdokk.features.updates.service import CodeRepository, UpdateService

_TICK_SECONDS = 10
_STOP_SECONDS = 2


def _keep_checking(service: UpdateService, stopped: Event) -> None:
    while not stopped.is_set():
        service.check_if_due(stopped)
        stopped.wait(_TICK_SECONDS)


def install(app: FastAPI, code: CodeRepository | None, clock: ClockPort) -> None:
    service = UpdateService(code, clock)
    app.include_router(build_updates_router(service))
    started = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(running: FastAPI) -> AsyncGenerator[Mapping[str, Any]]:
        async with started(running) as state:
            stopped = Event()
            thread = Thread(target=_keep_checking, args=(service, stopped), daemon=True)
            thread.start()
            try:
                yield state or {}
            finally:
                stopped.set()
                await asyncio.to_thread(thread.join, _STOP_SECONDS)

    app.router.lifespan_context = lifespan
