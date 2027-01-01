from typing import Protocol
from uuid import UUID

from nightdokk.core.pull_requests import PullRequest, RemoteProblem
from nightdokk.features.pull_requests.models import Publication


class PullRequestRepositoryPort(Protocol):
    def add(self, run_id: UUID, commit: str) -> None: ...

    def unfinished(self) -> list[Publication]: ...

    def save_published(self, publication: Publication, found: PullRequest) -> None: ...

    def save_ended(self, run_id: UUID, found: PullRequest | None) -> None: ...

    def save_problem(self, run_id: UUID, problem: RemoteProblem, message: str) -> None: ...
