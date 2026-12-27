from collections.abc import Iterable, Mapping
from datetime import datetime
from typing import Protocol
from uuid import UUID

from nightdokk.features.connected_devices.models import Device


class DeviceStore(Protocol):
    def devices(self) -> Mapping[bytes, Device]: ...

    def add(self, token_digest: bytes, device: Device) -> None: ...

    def remove(self, device_id: UUID) -> None: ...

    def remove_all(self) -> None: ...

    def drop_expired(self, token_digests: Iterable[bytes]) -> bool: ...

    def note_seen(self, token_digest: bytes, at: datetime) -> None: ...
