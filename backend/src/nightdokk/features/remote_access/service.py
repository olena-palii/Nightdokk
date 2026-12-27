import asyncio
from datetime import timedelta
from typing import Protocol
from uuid import UUID, uuid4

from nightdokk.core.ports import ClockPort
from nightdokk.features.device_gate.service import CONNECT_PATH, DeviceRegistry
from nightdokk.features.remote_access.models import ConnectedDevice, DeviceLink

LINK_LIFETIME = timedelta(minutes=10)


class RemoteAccessOffError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("Remote access is off")


class RemoteAccessUnavailableError(RuntimeError):
    pass


class NetworkSite(Protocol):
    async def open(self) -> str: ...

    async def close(self) -> None: ...

    async def finish(self, seconds: int) -> None: ...


class RemoteAccessService:
    def __init__(self, registry: DeviceRegistry, site: NetworkSite, clock: ClockPort) -> None:
        self._registry = registry
        self._site = site
        self._clock = clock
        self._changing = asyncio.Lock()
        self._enabled = False
        self._address: str | None = None

    @property
    def enabled(self) -> bool:
        return self._enabled

    async def turn_on(self) -> None:
        async with self._changing:
            await self._open()
            self._enabled = True

    async def _open(self) -> str:
        address = await self._site.open()
        if address != self._address:
            self._registry.forget_everything()
            self._address = address
        return address

    async def turn_off(self) -> None:
        async with self._changing:
            self._enabled = False
            self._registry.forget_everything()
            await self._site.close()

    async def stop(self, seconds: int) -> None:
        async with self._changing:
            self._enabled = False
            await self._site.finish(seconds)
            self._registry.forget_everything()

    async def new_link(self) -> DeviceLink:
        async with self._changing:
            if not self._enabled:
                raise RemoteAccessOffError
            address = await self._open()
            self._registry.forget_links()
            device_id = uuid4()
            return DeviceLink(
                device_id=device_id,
                url=f"{address}{CONNECT_PATH}{self._registry.new_link(device_id)}",
                expires_at=self._clock.now() + LINK_LIFETIME,
            )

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
