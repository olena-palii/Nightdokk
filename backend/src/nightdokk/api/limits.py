from fastapi import APIRouter

from nightdokk.app.catalog import CatalogService
from nightdokk.core.models import LimitWindow


def build_limits_router(catalog: CatalogService) -> APIRouter:
    router = APIRouter(prefix="/api/limits", tags=["limits"])

    @router.get("")
    def list_limits() -> list[LimitWindow]:
        return catalog.list_limits()

    return router
