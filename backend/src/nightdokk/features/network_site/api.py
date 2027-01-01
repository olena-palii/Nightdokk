import asyncio
import errno
import os
import socket
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

import uvicorn
from starlette.applications import Starlette
from starlette.routing import Mount
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

from nightdokk.features.connected_devices.models import NetworkAddress
from nightdokk.features.connected_devices.service import DeviceRegistry
from nightdokk.features.device_gate.api import DeviceGate, network_config
from nightdokk.features.network_site.ports import SiteNotBuiltError, SiteUnavailableError

_ENDS = "you disconnect it or turn remote access off"


@dataclass(frozen=True)
class HomeNetwork:
    address: Callable[[], str]
    build_site: Callable[[Path], str | None]
    usual_port: int
    newer_pages: Callable[[], Path | None]
    built_site: Path | None


def _listen_anew(host: str, port: int) -> socket.socket:
    try:
        return socket.create_server((host, port))
    except OSError:
        return socket.create_server((host, 0))


def _listen_again(address: NetworkAddress) -> socket.socket:
    try:
        return socket.create_server((address.host, address.port))
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE:
            raise
        raise SiteUnavailableError(
            f"Another program uses port {address.port}, which your devices know. "
            "Close it, or turn remote access off and on to get another port"
        ) from exc


class _Pages(StaticFiles):
    def __init__(self, own: Path, newer: Callable[[], Path | None]) -> None:
        super().__init__(directory=own, html=True)
        self._newer = newer

    def lookup_path(self, path: str) -> tuple[str, os.stat_result | None]:
        newer = self._newer()
        if newer is not None:
            found = StaticFiles(directory=newer, check_dir=False).lookup_path(path)
            if found[1] is not None:
                return found
        return super().lookup_path(path)


def _product(app: ASGIApp, pages: _Pages) -> ASGIApp:
    files = Starlette(routes=[Mount("/", pages)])

    async def product(scope: Scope, receive: Receive, send: Send) -> None:
        part = app if scope["path"].startswith("/api/") else files
        await part(scope, receive, send)

    return product


class _EmbeddedServer(uvicorn.Server):
    _deadline: float | None = None

    @contextmanager
    def capture_signals(self) -> Generator[None]:
        yield

    def finish(self, deadline: float) -> None:
        self._deadline = asyncio.get_running_loop().time() + deadline - monotonic()
        self.config.timeout_graceful_shutdown = None
        self.should_exit = True

    async def _wait_tasks_to_complete(self) -> None:
        async with asyncio.timeout_at(self._deadline):
            await super()._wait_tasks_to_complete()


@dataclass(frozen=True)
class _Listening:
    address: NetworkAddress
    server: _EmbeddedServer
    task: asyncio.Task[None]


class HomeNetworkSite:
    def __init__(self, app: ASGIApp, registry: DeviceRegistry, network: HomeNetwork) -> None:
        self._app = app
        self._registry = registry
        self._network = network
        self._pages: TemporaryDirectory[str] | None = None
        self._listening: _Listening | None = None

    @property
    def is_open(self) -> bool:
        return self._listening is not None and not self._listening.task.done()

    async def open(
        self, kept: NetworkAddress | None, save: Callable[[NetworkAddress], None]
    ) -> None:
        await self._home_address()
        site = await self._site()
        host = await self._home_address()
        previous = self._listening
        if previous is not None and self.is_open and previous.address.host == host:
            return
        listener = self._listen(host, kept)
        address = NetworkAddress(host, listener.getsockname()[1])
        try:
            save(address)
        except BaseException:
            listener.close()
            raise
        self._listening = self._serve(listener, address, site)
        await self._stop(previous)

    async def _home_address(self) -> str:
        try:
            return await asyncio.to_thread(self._network.address)
        except RuntimeError as exc:
            raise SiteUnavailableError(str(exc)) from exc

    async def _site(self) -> Path:
        if self._network.built_site is not None:
            return self._network.built_site
        self._pages = self._pages or TemporaryDirectory(prefix="nightdokk-site-")
        folder = Path(self._pages.name)
        await asyncio.to_thread(self._build_missing, self._pages)
        return folder

    def _build_missing(self, pages: TemporaryDirectory[str]) -> None:
        folder = Path(pages.name)
        if (folder / "index.html").is_file():
            return
        folder.mkdir(mode=0o700, exist_ok=True)
        problem = self._network.build_site(folder)
        if problem is not None:
            pages.cleanup()
            raise SiteNotBuiltError(problem)

    def _listen(self, host: str, kept: NetworkAddress | None) -> socket.socket:
        try:
            if kept is not None and kept.host == host:
                return _listen_again(kept)
            return _listen_anew(host, self._network.usual_port)
        except OSError as exc:
            raise SiteUnavailableError(f"Cannot listen on {host}: {exc}") from exc

    def _serve(self, listener: socket.socket, address: NetworkAddress, pages: Path) -> _Listening:
        cookie = f"nightdokk-{address.port}"
        product = _product(self._app, _Pages(pages, self._network.newer_pages))
        gate = DeviceGate(product, self._registry, cookie, _ENDS)
        server = _EmbeddedServer(network_config(gate))
        return _Listening(address, server, asyncio.create_task(server.serve([listener])))

    async def _stop(self, listening: _Listening | None) -> None:
        if listening is not None:
            listening.server.should_exit = True
            await asyncio.wait({listening.task})

    async def finish(self, deadline: float) -> None:
        if self._listening is not None:
            self._listening.server.finish(deadline)
        await self.close()

    async def close(self) -> None:
        listening, self._listening = self._listening, None
        await self._stop(listening)
        pages, self._pages = self._pages, None
        if pages is not None:
            pages.cleanup()
