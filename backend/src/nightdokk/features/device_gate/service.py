import asyncio
from contextlib import suppress
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID, uuid4

from nightdokk.core.ports import ClockPort

CONNECT_PATH = "/connect/"
DEVICE_LIFETIME = timedelta(days=30)
_SECRET_BYTES = 32


@dataclass(frozen=True)
class Device:
    id: UUID
    name: str
    connected_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    removed: asyncio.Event = field(default_factory=asyncio.Event, compare=False, repr=False)


@dataclass(frozen=True)
class _Link:
    device_id: UUID
    made_at: datetime


def _digest(secret: str) -> bytes:
    return sha256(secret.encode("utf-8", "surrogatepass")).digest()


class DeviceRegistry:
    def __init__(self, clock: ClockPort, link_lifetime: timedelta = timedelta.max) -> None:
        self._clock = clock
        self._link_lifetime = link_lifetime
        self._links: dict[bytes, _Link] = {}
        self._devices: dict[bytes, Device] = {}

    def new_link(self, device_id: UUID | None = None) -> str:
        self._links = {code: link for code, link in self._links.items() if self._is_fresh(link)}
        code = token_urlsafe(_SECRET_BYTES)
        self._links[_digest(code)] = _Link(device_id or uuid4(), self._clock.now())
        return code

    def _is_fresh(self, link: _Link) -> bool:
        return self._clock.now() - link.made_at < self._link_lifetime

    def link_works(self, code: str) -> bool:
        link = self._links.get(_digest(code))
        return link is not None and self._is_fresh(link)

    def redeem(self, code: str, name: str) -> str | None:
        if not self.link_works(code):
            return None
        device_id = self._links.pop(_digest(code)).device_id
        token = token_urlsafe(_SECRET_BYTES)
        now = self._clock.now()
        self._devices[_digest(token)] = Device(device_id, name, now, now, now + DEVICE_LIFETIME)
        return token

    def recognise(self, token: str) -> Device | None:
        key = _digest(token)
        device = self._devices.get(key)
        now = self._clock.now()
        if device is None or now >= device.expires_at:
            return None
        self._devices[key] = replace(device, last_seen_at=now)
        return device

    def devices(self) -> tuple[Device, ...]:
        now = self._clock.now()
        return tuple(device for device in self._devices.values() if now < device.expires_at)

    def forget_links(self) -> None:
        self._links.clear()

    def forget_everything(self) -> None:
        self.forget_links()
        self.remove_all()

    def remove(self, device_id: UUID) -> None:
        for key, device in tuple(self._devices.items()):
            if device.id == device_id:
                del self._devices[key]
                device.removed.set()

    def remove_all(self) -> None:
        for device in self._devices.values():
            device.removed.set()
        self._devices.clear()

    async def until_gone(self, device: Device) -> None:
        left = device.expires_at - self._clock.now()
        with suppress(TimeoutError):
            await asyncio.wait_for(device.removed.wait(), left.total_seconds())
