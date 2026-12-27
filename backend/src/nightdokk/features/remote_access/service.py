import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import timedelta
from uuid import UUID, uuid4

from nightdokk.core.ports import ClockPort
from nightdokk.features.connected_devices.models import NetworkAddress
from nightdokk.features.connected_devices.service import CONNECT_PATH, DeviceRegistry
from nightdokk.features.network_site.ports import (
    NetworkSite,
    SiteNotBuiltError,
    SiteUnavailableError,
)
from nightdokk.features.remote_access.models import ConnectedDevice, DeviceLink
from nightdokk.features.remote_access.ports import RemoteAccessStore

LINK_LIFETIME = timedelta(minutes=10)
REOPENING = "reopen remote access"
_RETRY_SECONDS = 10
_UNKNOWN_PROBLEM = "Something went wrong. The log of Nightdokk says what"
_BUILD_RETRY_SECONDS = 300
_CLEANUP_SECONDS = 3600
_logger = logging.getLogger(__name__)


class RemoteAccessOffError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("Remote access is off")


def _retry_seconds(problem: Exception) -> float:
    return _BUILD_RETRY_SECONDS if isinstance(problem, SiteNotBuiltError) else _RETRY_SECONDS


class RemoteAccessService:
    def __init__(
        self,
        registry: DeviceRegistry,
        site: NetworkSite,
        store: RemoteAccessStore,
        clock: ClockPort,
    ) -> None:
        self._registry = registry
        self._site = site
        self._store = store
        self._clock = clock
        self._changing = asyncio.Lock()
        self._reopening: asyncio.Task[None] | None = None
        self._cleaning: asyncio.Task[None] | None = None
        self._pause: Callable[[float], Awaitable[None]] = asyncio.sleep
        self._address: NetworkAddress | None = None
        self._problem: str | None = None

    @property
    def enabled(self) -> bool:
        return self._address is not None

    @property
    def available(self) -> bool:
        return self.enabled and self._site.is_open and self._problem is None

    @property
    def problem(self) -> str | None:
        return self._problem if self.enabled else None

    def start(self, pause: Callable[[float], Awaitable[None]]) -> None:
        self._pause = pause
        self._address = self._store.address()
        if self._address is not None:
            self._registry.restore()
            self._try_again_after(0)
        self._cleaning = asyncio.create_task(self._clean_up())

    async def _clean_up(self) -> None:
        while True:
            await self._pause(_CLEANUP_SECONDS)
            self._registry.drop_expired()

    def _try_again_after(self, seconds: float) -> None:
        self._stop_trying()
        self._reopening = asyncio.create_task(self._reopen(seconds), name=REOPENING)

    def _stop_trying(self) -> None:
        if self._reopening is not None:
            self._reopening.cancel()
            self._reopening = None

    async def _reopen(self, seconds: float) -> None:
        if seconds > 0:
            await self._pause(seconds)
        while (retry := await self._try_to_reopen()) is not None:
            await self._pause(retry)

    async def _try_to_reopen(self) -> float | None:
        async with self._changing:
            if not self.enabled or self.available:
                return None
            try:
                await self._open()
            except Exception as exc:
                if not isinstance(exc, SiteUnavailableError):
                    _logger.exception("Remote access could not be opened")
                return _retry_seconds(exc)
            return None

    async def _open_now(self) -> None:
        try:
            await self._open()
        except Exception as exc:
            if self.enabled:
                self._try_again_after(_retry_seconds(exc))
            raise
        self._stop_trying()

    async def stop(self, deadline: float) -> None:
        async with self._changing:
            for task in (self._reopening, self._cleaning):
                if task is not None:
                    task.cancel()
                    await asyncio.wait({task})
            await self._site.finish(deadline)

    async def turn_on(self) -> None:
        async with self._changing:
            await self._open_now()

    async def _open(self) -> None:
        try:
            await self._site.open(self._address, self._save)
        except Exception as exc:
            known = isinstance(exc, SiteUnavailableError)
            self._problem = str(exc) if known else _UNKNOWN_PROBLEM
            raise
        self._problem = None

    def _save(self, address: NetworkAddress) -> None:
        if address == self._address:
            return
        self._store.turn_on(address)
        self._registry.forget_in_memory()
        self._address = address

    async def turn_off(self) -> None:
        async with self._changing:
            self._store.turn_off()
            self._registry.forget_in_memory()
            self._address = None
            await self._site.close()

    async def new_link(self) -> DeviceLink:
        async with self._changing:
            if not self.enabled:
                raise RemoteAccessOffError
            await self._open_now()
            self._registry.forget_links()
            device_id = uuid4()
            return DeviceLink(
                device_id=device_id,
                url=f"{self._url()}{CONNECT_PATH}{self._registry.new_link(device_id)}",
                expires_at=self._clock.now() + LINK_LIFETIME,
            )

    def _url(self) -> str:
        if self._address is None:
            raise RemoteAccessOffError
        return f"http://{self._address.host}:{self._address.port}"

    def unused_link(self) -> UUID | None:
        return self._registry.unused_link()

    def devices(self, current: UUID | None) -> tuple[ConnectedDevice, ...]:
        return tuple(
            ConnectedDevice(
                id=device.id,
                name=device.name,
                connected_at=device.connected_at,
                last_seen_at=device.last_seen_at,
                this_device=device.id == current,
            )
            for device in self._registry.devices()
        )

    def remove(self, device_id: UUID) -> None:
        self._registry.remove(device_id)

    def remove_all(self) -> None:
        self._registry.remove_all()
