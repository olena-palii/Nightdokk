from uuid import UUID, uuid4

from nightdokk.core.ports import ClockPort
from nightdokk.features.inbox.models import InboxItem, NewInboxItem
from nightdokk.features.inbox.ports import InboxRepository


class UnknownInboxItemError(Exception):
    def __init__(self, item_id: UUID) -> None:
        super().__init__(f"Inbox item {item_id} does not exist")


class InboxService:
    def __init__(self, items: InboxRepository, clock: ClockPort) -> None:
        self._items = items
        self._clock = clock

    def items(self) -> list[InboxItem]:
        return self._items.list_kept()

    def capture(self, new: NewInboxItem) -> InboxItem:
        item = InboxItem(id=uuid4(), text=new.text, created_at=self._clock.now())
        self._items.add(item)
        return item

    def dismiss(self, item_id: UUID) -> InboxItem:
        item = self._items.dismiss(item_id, self._clock.now())
        if item is None:
            raise UnknownInboxItemError(item_id)
        return item
