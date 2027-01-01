from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from nightdokk.core.models import CommitSha
from nightdokk.core.pull_request_checks import PullRequestState


@dataclass(frozen=True)
class PullRequestFacts:
    state: PullRequestState | None
    wanted: CommitSha | None
    has_work: bool


class RunPullRequestsPort(Protocol):
    def facts(self, run_id: UUID, head: CommitSha | None) -> PullRequestFacts | None: ...

    def add(self, run_id: UUID, commit: CommitSha) -> None: ...


class NoPullRequests:
    def facts(self, run_id: UUID, head: CommitSha | None) -> PullRequestFacts | None:
        return None

    def add(self, run_id: UUID, commit: CommitSha) -> None:
        raise ValueError(f"Run {run_id} has no pull request, so {commit} cannot be published")
