from datetime import datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe

from nightdokk.core.ports import ClockPort

DEVICE_LIFETIME = timedelta(days=30)
_SECRET_BYTES = 32


def _digest(secret: str) -> bytes:
    return sha256(secret.encode("utf-8", "surrogatepass")).digest()


class DeviceRegistry:
    def __init__(self, clock: ClockPort) -> None:
        self._clock = clock
        self._links: set[bytes] = set()
        self._devices: dict[bytes, datetime] = {}

    def new_link(self) -> str:
        code = token_urlsafe(_SECRET_BYTES)
        self._links.add(_digest(code))
        return code

    def link_works(self, code: str) -> bool:
        return _digest(code) in self._links

    def redeem(self, code: str) -> str | None:
        if not self.link_works(code):
            return None
        self._links.remove(_digest(code))
        token = token_urlsafe(_SECRET_BYTES)
        self._devices[_digest(token)] = self._clock.now() + DEVICE_LIFETIME
        return token

    def is_allowed(self, token: str) -> bool:
        expires_at = self._devices.get(_digest(token))
        return expires_at is not None and self._clock.now() < expires_at
