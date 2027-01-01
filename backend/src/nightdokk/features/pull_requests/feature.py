from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.features.pull_requests.service import PullRequests, Remotes
from nightdokk.features.pull_requests.sqlite import SqlitePullRequestRepository


def build(database: Database, remotes: Remotes, clock: ClockPort) -> PullRequests:
    return PullRequests(SqlitePullRequestRepository(database), remotes, clock)
