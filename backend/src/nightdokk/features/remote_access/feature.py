import asyncio
from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import FastAPI

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.features.connected_devices.service import DeviceRegistry
from nightdokk.features.connected_devices.sqlite import SqliteRemoteAccessStore
from nightdokk.features.network_site.api import HomeNetwork, HomeNetworkSite
from nightdokk.features.remote_access.api import build_remote_access_router
from nightdokk.features.remote_access.service import LINK_LIFETIME, RemoteAccessService

_USUAL_PORT = 5180


@dataclass(frozen=True)
class RemoteAccessWiring:
    clock: ClockPort
    home_address: Callable[[], str]
    build_site: Callable[[Path], str | None]
    stop_deadline: Callable[[], float]
    port: int = _USUAL_PORT
    pause: Callable[[float], Awaitable[None]] = asyncio.sleep
    newer_pages: Callable[[], Path | None] = lambda: None
    built_site: Path | None = None


def install(app: FastAPI, database: Database, wiring: RemoteAccessWiring) -> None:
    store = SqliteRemoteAccessStore(database)
    registry = DeviceRegistry(wiring.clock, LINK_LIFETIME, store)
    network = HomeNetwork(
        wiring.home_address, wiring.build_site, wiring.port, wiring.newer_pages, wiring.built_site
    )
    site = HomeNetworkSite(app, registry, network)
    service = RemoteAccessService(registry, site, store, wiring.clock)
    app.include_router(build_remote_access_router(service))
    started = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(running: FastAPI) -> AsyncGenerator[Mapping[str, Any]]:
        async with started(running) as state:
            service.start(wiring.pause)
            try:
                yield state or {}
            finally:
                await service.stop(wiring.stop_deadline())

    app.router.lifespan_context = lifespan
