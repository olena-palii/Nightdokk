from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StrictBool


class ConnectedDevice(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    name: str
    connected_at: datetime
    last_seen_at: datetime
    this_device: bool


class RemoteAccess(BaseModel):
    model_config = ConfigDict(frozen=True)

    enabled: bool
    available: bool
    problem: str | None
    unused_link: UUID | None
    on_this_computer: bool
    devices: tuple[ConnectedDevice, ...]


class RemoteAccessChange(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    enabled: StrictBool


class DeviceLink(BaseModel):
    model_config = ConfigDict(frozen=True)

    device_id: UUID
    url: str
    expires_at: datetime
