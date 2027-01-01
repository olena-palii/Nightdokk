from fastapi import FastAPI

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.features.inbox.api import build_inbox_router
from nightdokk.features.inbox.service import InboxService
from nightdokk.features.inbox.sqlite import SqliteInboxRepository


def install(app: FastAPI, database: Database, clock: ClockPort) -> None:
    app.include_router(build_inbox_router(InboxService(SqliteInboxRepository(database), clock)))
