import asyncio
import socket
from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, cast

import uvicorn
from fastapi import FastAPI
from starlette.applications import Starlette
from starlette.routing import Mount
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

from nightdokk.core.ports import ClockPort
from nightdokk.features.device_gate.api import DeviceGate, embedded_network_server
from nightdokk.features.device_gate.service import DeviceRegistry
from nightdokk.features.remote_access.api import build_remote_access_router
from nightdokk.features.remote_access.service import (
    LINK_LIFETIME,
    RemoteAccessService,
    RemoteAccessUnavailableError,
)

_USUAL_PORT = 5180


@dataclass(frozen=True)
class RemoteAccessWiring:
    clock: ClockPort
    home_address: Callable[[], str]
    build_site: Callable[[Path], str | None]
    seconds_to_stop: Callable[[], float]
    port: int = _USUAL_PORT


def _listen(address: str, port: int) -> socket.socket:
    try:
        return socket.create_server((address, port))
    except OSError:
        return socket.create_server((address, 0))


def _product(app: ASGIApp, pages: Path) -> ASGIApp:
    files = Starlette(routes=[Mount("/", StaticFiles(directory=pages, html=True))])

    async def product(scope: Scope, receive: Receive, send: Send) -> None:
        part = app if scope["path"].startswith("/api/") else files
        await part(scope, receive, send)

    return product


@dataclass(frozen=True)
class _Listening:
    address: str
    url: str
    server: uvicorn.Server
    task: asyncio.Task[None]


class _HomeNetworkSite:
    def __init__(self, app: ASGIApp, registry: DeviceRegistry, wiring: RemoteAccessWiring) -> None:
        self._app = app
        self._registry = registry
        self._wiring = wiring
        self._pages: TemporaryDirectory[str] | None = None
        self._listening: _Listening | None = None

    async def open(self) -> str:
        try:
            address = await asyncio.to_thread(self._wiring.home_address)
        except RuntimeError as exc:
            raise RemoteAccessUnavailableError(str(exc)) from exc
        self._pages = self._pages or TemporaryDirectory(prefix="nightdokk-site-")
        await asyncio.to_thread(self._build_missing, self._pages)
        if self._listening is not None and self._listening.address == address:
            return self._listening.url
        opened = self._start_listening(address, Path(self._pages.name))
        await self._stop_listening()
        self._listening = opened
        return opened.url

    def _build_missing(self, pages: TemporaryDirectory[str]) -> None:
        folder = Path(pages.name)
        if (folder / "index.html").is_file():
            return
        folder.mkdir(mode=0o700, exist_ok=True)
        problem = self._wiring.build_site(folder)
        if problem is not None:
            pages.cleanup()
            raise RemoteAccessUnavailableError(problem)

    def _start_listening(self, address: str, pages: Path) -> _Listening:
        try:
            listener = _listen(address, self._wiring.port)
        except OSError as exc:
            raise RemoteAccessUnavailableError(f"Cannot listen on {address}: {exc}") from exc
        port: int = listener.getsockname()[1]
        gate = DeviceGate(_product(self._app, pages), self._registry, f"nightdokk-{port}")
        server = embedded_network_server(gate)
        task = asyncio.create_task(server.serve([listener]))
        return _Listening(address, f"http://{address}:{port}", server, task)

    async def _stop_listening(self) -> None:
        listening, self._listening = self._listening, None
        if listening is not None:
            listening.server.should_exit = True
            await listening.task

    async def finish(self) -> None:
        if self._listening is not None:
            seconds = self._wiring.seconds_to_stop()
            self._listening.server.config.timeout_graceful_shutdown = cast(int, seconds)
        await self.close()

    async def close(self) -> None:
        await self._stop_listening()
        pages, self._pages = self._pages, None
        if pages is not None:
            pages.cleanup()


def install(app: FastAPI, wiring: RemoteAccessWiring) -> None:
    registry = DeviceRegistry(wiring.clock, LINK_LIFETIME)
    site = _HomeNetworkSite(app, registry, wiring)
    service = RemoteAccessService(registry, site, wiring.clock)
    app.include_router(build_remote_access_router(service))
    started = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(running: FastAPI) -> AsyncGenerator[Mapping[str, Any]]:
        async with started(running) as state:
            try:
                yield state or {}
            finally:
                await service.stop()

    app.router.lifespan_context = lifespan
