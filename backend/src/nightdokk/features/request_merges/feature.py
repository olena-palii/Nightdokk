from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_requests import Remotes
from nightdokk.features.request_merges.service import RequestMerges
from nightdokk.features.request_merges.sqlite import SqliteRequestMergesRepository


def build(
    database: Database, remotes: Remotes | None, clock: ClockPort
) -> tuple[RequestMerges, ...]:
    if remotes is None:
        return ()
    return (RequestMerges(SqliteRequestMergesRepository(database), remotes.github, clock),)
