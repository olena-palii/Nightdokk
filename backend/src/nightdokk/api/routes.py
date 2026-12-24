from collections.abc import Sequence

from fastapi import APIRouter, FastAPI
from pydantic import BaseModel
from starlette.types import Lifespan

from nightdokk.app.health import HealthService


class HealthResponse(BaseModel):
    status: str
    version: str
    flags: dict[str, bool]


def build_api_router(health_service: HealthService) -> APIRouter:
    router = APIRouter(prefix="/api")

    @router.get("/health", response_model=HealthResponse)
    def get_health() -> HealthResponse:
        snapshot = health_service.get_health()
        return HealthResponse(
            status=snapshot.status,
            version=snapshot.version,
            flags=snapshot.flags.as_dict(),
        )

    return router


def create_fastapi_app(
    version: str,
    routers: Sequence[APIRouter],
    *,
    lifespan: Lifespan[FastAPI] | None = None,
) -> FastAPI:
    app = FastAPI(title="Nightdokk Control Plane", version=version, lifespan=lifespan)
    for router in routers:
        app.include_router(router)
    return app
