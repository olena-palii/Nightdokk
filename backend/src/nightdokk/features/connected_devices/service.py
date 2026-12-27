import asyncio
from collections.abc import Iterable, Mapping
from contextlib import suppress
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID, uuid4

from nightdokk.core.ports import ClockPort
from nightdokk.features.connected_devices.models import Device
from nightdokk.features.connected_devices.ports import DeviceStore

CONNECT_PATH = "/connect/"
DEVICE_LIFETIME = timedelta(days=30)
_SEEN_SAVED_EVERY = timedelta(minutes=5)
_SECRET_BYTES = 32


@dataclass(frozen=True)
class _Link:
    device_id: UUID
    made_at: datetime


class _MemoryOnly:
    def devices(self) -> Mapping[bytes, Device]:
        return {}

    def add(self, token_digest: bytes, device: Device) -> None:
        pass

    def remove(self, device_id: UUID) -> None:
        pass

    def remove_all(self) -> None:
        pass

    def drop_expired(self, token_digests: Iterable[bytes]) -> bool:
        return True

    def note_seen(self, token_digest: bytes, at: datetime) -> None:
        pass


def _digest(secret: str) -> bytes:
    return sha256(secret.encode("utf-8", "surrogatepass")).digest()


class DeviceRegistry:
    def __init__(
        self,
        clock: ClockPort,
        link_lifetime: timedelta = timedelta.max,
        store: DeviceStore | None = None,
    ) -> None:
        self._clock = clock
        self._link_lifetime = link_lifetime
        self._store = store or _MemoryOnly()
        self._links: dict[bytes, _Link] = {}
        self._devices: dict[bytes, Device] = {}

    def restore(self) -> None:
        self._devices = dict(self._store.devices())
        self.drop_expired()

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
        device_id = self._links[_digest(code)].device_id
        token = token_urlsafe(_SECRET_BYTES)
        now = self._clock.now()
        device = Device(device_id, name, now, now, now + DEVICE_LIFETIME, now)
        self._store.add(_digest(token), device)
        del self._links[_digest(code)]
        self._devices[_digest(token)] = device
        return token

    def recognise(self, token: str) -> Device | None:
        key = _digest(token)
        device = self._devices.get(key)
        now = self._clock.now()
        if device is None or now >= device.expires_at:
            return None
        seen = replace(device, last_seen_at=now)
        if now - device.seen_saved_at >= _SEEN_SAVED_EVERY:
            seen = replace(seen, seen_saved_at=now)
            self._store.note_seen(key, now)
        self._devices[key] = seen
        return device

    def devices(self) -> tuple[Device, ...]:
        self.drop_expired()
        now = self._clock.now()
        return tuple(device for device in self._devices.values() if now < device.expires_at)

    def drop_expired(self) -> None:
        now = self._clock.now()
        expired = [key for key, device in self._devices.items() if now >= device.expires_at]
        if expired and self._store.drop_expired(expired):
            for key in expired:
                del self._devices[key]

    def unused_link(self) -> UUID | None:
        return next((link.device_id for link in self._links.values()), None)

    def forget_links(self) -> None:
        self._links.clear()

    def forget_in_memory(self) -> None:
        self.forget_links()
        self._let_all_go()

    def remove(self, device_id: UUID) -> None:
        self._store.remove(device_id)
        for key, device in tuple(self._devices.items()):
            if device.id == device_id:
                del self._devices[key]
                device.removed.set()

    def remove_all(self) -> None:
        self._store.remove_all()
        self._let_all_go()

    def _let_all_go(self) -> None:
        for device in self._devices.values():
            device.removed.set()
        self._devices.clear()

    async def until_gone(self, device: Device) -> None:
        left = device.expires_at - self._clock.now()
        with suppress(TimeoutError):
            await asyncio.wait_for(device.removed.wait(), left.total_seconds())
