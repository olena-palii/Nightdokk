from fastapi import APIRouter

from nightdokk.features.analytics.models import TagAnalytics
from nightdokk.features.analytics.service import AnalyticsService


def build_analytics_router(service: AnalyticsService) -> APIRouter:
    router = APIRouter(prefix="/api/analytics", tags=["analytics"])

    @router.get("/tags")
    def tag_analytics(tags: str | None = None) -> list[str] | list[TagAnalytics]:
        if tags is None:
            return service.list_tags()
        requested = tuple(tag for tag in tags.split(",") if tag)
        return service.compare(requested)

    return router
