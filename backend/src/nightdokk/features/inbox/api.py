from uuid import UUID

from fastapi import APIRouter

from nightdokk.api.errors import http_errors
from nightdokk.features.inbox.models import InboxItem, NewInboxItem
from nightdokk.features.inbox.service import InboxService, UnknownInboxItemError


def build_inbox_router(service: InboxService) -> APIRouter:
    router = APIRouter(prefix="/api/inbox", tags=["inbox"])

    @router.get("")
    def list_inbox() -> list[InboxItem]:
        return service.items()

    @router.post("", status_code=201)
    def capture_to_inbox(body: NewInboxItem) -> InboxItem:
        return service.capture(body)

    @router.delete("/{item_id}")
    def dismiss_inbox_item(item_id: UUID) -> InboxItem:
        with http_errors((UnknownInboxItemError, 404)):
            return service.dismiss(item_id)

    return router
