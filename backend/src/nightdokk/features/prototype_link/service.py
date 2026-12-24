from collections.abc import Callable
from typing import Protocol


class RunningServer(Protocol):
    def close(self) -> None: ...


class LinkRequests(Protocol):
    def ask(self) -> str | None: ...

    async def open(self, new_link: Callable[[], str]) -> RunningServer: ...

    def remove(self) -> None: ...


type WhenParentStops = Callable[[Callable[[], None]], None]
