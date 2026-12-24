from fastapi import FastAPI

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.analytics.api import build_analytics_router
from nightdokk.features.analytics.service import AnalyticsService
from nightdokk.features.analytics.sqlite import SqliteAnalyticsRepository


def install(app: FastAPI, database: Database) -> None:
    app.include_router(
        build_analytics_router(AnalyticsService(SqliteAnalyticsRepository(database)))
    )
