from datetime import datetime
from typing import Protocol
from uuid import UUID

from nightdokk.core.pull_request_checks import Judgement
from nightdokk.core.pull_requests import PullRequest, RemoteProblem
from nightdokk.features.pull_requests.models import Publication, Published


class PullRequestRepositoryPort(Protocol):
    def add(self, run_id: UUID, commit: str) -> None: ...

    def unfinished(self) -> list[Publication]: ...

    def save_published(
        self, publication: Publication, found: PullRequest, at: datetime
    ) -> None: ...

    def published(self) -> list[Published]: ...

    def save_judgement(self, published: Published, judgement: Judgement, at: datetime) -> None: ...

    def save_ended(self, run_id: UUID, found: PullRequest | None) -> None: ...

    def save_problem(
        self, run_id: UUID, commit: str, problem: RemoteProblem, message: str
    ) -> None: ...
