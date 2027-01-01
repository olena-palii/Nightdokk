from dataclasses import dataclass

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_requests import Remotes
from nightdokk.core.request_comments import RunCommentsPort
from nightdokk.core.run_pull_requests import NoPullRequests, RunPullRequestsPort
from nightdokk.features.pull_requests.service import PullRequests
from nightdokk.features.pull_requests.sqlite import SqlitePullRequestRepository


@dataclass(frozen=True)
class RunsOnGitHub:
    requests: RunPullRequestsPort
    beside: tuple[PullRequests, ...] = ()


def build(
    database: Database, remotes: Remotes | None, clock: ClockPort, comments: RunCommentsPort
) -> RunsOnGitHub:
    if remotes is None:
        return RunsOnGitHub(NoPullRequests())
    repository = SqlitePullRequestRepository(database, remotes.projects)
    requests = PullRequests(repository, remotes, clock, comments)
    return RunsOnGitHub(requests, (requests,))
