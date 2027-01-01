from datetime import datetime
from typing import Protocol
from uuid import UUID

from nightdokk.features.inbox.models import InboxItem


class InboxRepository(Protocol):
    def add(self, item: InboxItem) -> None: ...

    def list_kept(self) -> list[InboxItem]: ...

    def dismiss(self, item_id: UUID, at: datetime) -> InboxItem | None: ...
