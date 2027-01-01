from pathlib import Path

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_requests import Remotes
from nightdokk.features.request_checks.service import RequestChecks
from nightdokk.features.request_checks.sqlite import SqliteRequestChecksRepository


def build(
    database: Database, remotes: Remotes | None, artifacts: Path, clock: ClockPort
) -> tuple[RequestChecks, ...]:
    if remotes is None:
        return ()
    repository = SqliteRequestChecksRepository(database, remotes.projects)
    return (RequestChecks(repository, remotes, artifacts, clock),)
