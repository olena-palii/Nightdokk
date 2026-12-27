from collections.abc import Callable
from typing import Protocol

from nightdokk.features.connected_devices.models import NetworkAddress


class SiteUnavailableError(RuntimeError):
    pass


class SiteNotBuiltError(SiteUnavailableError):
    pass


class NetworkSite(Protocol):
    @property
    def is_open(self) -> bool: ...

    async def open(
        self, kept: NetworkAddress | None, save: Callable[[NetworkAddress], None]
    ) -> None: ...

    async def close(self) -> None: ...

    async def finish(self, deadline: float) -> None: ...
