from fastapi import APIRouter

from nightdokk.app.catalog import CatalogService
from nightdokk.core.models import Node


def build_nodes_router(catalog: CatalogService) -> APIRouter:
    router = APIRouter(prefix="/api/nodes", tags=["nodes"])

    @router.get("")
    def list_nodes() -> list[Node]:
        return catalog.list_nodes()

    return router
