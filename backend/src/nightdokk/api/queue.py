from collections.abc import Callable

from fastapi import APIRouter

from nightdokk.core.queue_holds import QueueHold, RunQueue


def build_queue_router(holds: Callable[[], tuple[QueueHold, ...]]) -> APIRouter:
    router = APIRouter(prefix="/api/queue", tags=["runs"])

    @router.get("")
    def get_queue() -> RunQueue:
        return RunQueue(holds=holds())

    return router
