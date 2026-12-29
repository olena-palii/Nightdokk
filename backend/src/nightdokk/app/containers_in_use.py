from collections.abc import Generator
from contextlib import contextmanager
from uuid import UUID


class ContainersInUse:
    def __init__(self) -> None:
        self._owners: set[UUID] = set()

    @contextmanager
    def using(self, owner: UUID) -> Generator[None]:
        self._owners.add(owner)
        try:
            yield
        finally:
            self._owners.discard(owner)

    def __contains__(self, owner: UUID) -> bool:
        return owner in self._owners
