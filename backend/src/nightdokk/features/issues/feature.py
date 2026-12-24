from fastapi import FastAPI

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.features.issues.api import build_issues_router
from nightdokk.features.issues.service import IssueService
from nightdokk.features.issues.sqlite import SqliteIssueRepository


def install(app: FastAPI, database: Database, clock: ClockPort) -> None:
    app.include_router(build_issues_router(IssueService(SqliteIssueRepository(database), clock)))
