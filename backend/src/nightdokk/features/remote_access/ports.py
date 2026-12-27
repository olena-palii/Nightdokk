from typing import Protocol

from nightdokk.features.connected_devices.models import NetworkAddress


class RemoteAccessStore(Protocol):
    def address(self) -> NetworkAddress | None: ...

    def turn_on(self, address: NetworkAddress) -> None: ...

    def turn_off(self) -> None: ...
