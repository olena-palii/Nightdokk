import asyncio
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from threading import Event, Thread
from typing import Any

from fastapi import FastAPI

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.container_load import ContainerLoadPort
from nightdokk.features.resource_usage.api import build_resource_usage_router
from nightdokk.features.resource_usage.service import ResourceUsage
from nightdokk.features.resource_usage.sqlite import SqliteResourceUsageRepository

_STOP_SECONDS = 5


def install(
    app: FastAPI,
    database: Database,
    source: ContainerLoadPort | None,
    working: Callable[[], bool],
) -> None:
    usage = ResourceUsage(SqliteResourceUsageRepository(database), source, working)
    app.include_router(build_resource_usage_router(usage))
    if source is not None:
        _measure_while_served(app, usage)


def _measure_while_served(app: FastAPI, usage: ResourceUsage) -> None:
    served = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(served_app: Any) -> AsyncGenerator[Any]:
        stopped = Event()
        thread = Thread(target=usage.run, args=(stopped,), daemon=True)
        async with served(served_app) as state:
            thread.start()
            try:
                yield state
            finally:
                stopped.set()
                await asyncio.to_thread(thread.join, _STOP_SECONDS)

    app.router.lifespan_context = lifespan
