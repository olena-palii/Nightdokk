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


def _digest(secret: str) -> bytes:
    return sha256(secret.encode("utf-8", "surrogatepass")).digest()


class DeviceRegistry:
    def __init__(self, clock: ClockPort, link_lifetime: timedelta = timedelta.max) -> None:
        self._clock = clock
        self._link_lifetime = link_lifetime
        self._links: dict[bytes, datetime] = {}
        self._devices: dict[bytes, Device] = {}

    def new_link(self) -> str:
        now = self._clock.now()
        self._links = {link: made for link, made in self._links.items() if self._is_fresh(made)}
        code = token_urlsafe(_SECRET_BYTES)
        self._links[_digest(code)] = now
        return code

    def _is_fresh(self, made_at: datetime) -> bool:
        return self._clock.now() - made_at < self._link_lifetime

    def link_works(self, code: str) -> bool:
        made_at = self._links.get(_digest(code))
        return made_at is not None and self._is_fresh(made_at)

    def redeem(self, code: str, name: str) -> str | None:
        if not self.link_works(code):
            return None
        del self._links[_digest(code)]
        token = token_urlsafe(_SECRET_BYTES)
        now = self._clock.now()
        self._devices[_digest(token)] = Device(uuid4(), name, now, now, now + DEVICE_LIFETIME)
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

    def remove(self, device_id: UUID) -> bool:
        key = next((key for key, device in self._devices.items() if device.id == device_id), None)
        if key is None:
            return False
        self._devices.pop(key).removed.set()
        return True

    def forget_everything(self) -> None:
        self._links.clear()
        for device in self.devices():
            self.remove(device.id)
        self._devices.clear()

    async def until_gone(self, device: Device) -> None:
        left = device.expires_at - self._clock.now()
        with suppress(TimeoutError):
            await asyncio.wait_for(device.removed.wait(), left.total_seconds())
