from datetime import datetime
from typing import Protocol
from uuid import UUID

from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import PullRequest, RemoteError
from nightdokk.features.pull_requests.models import (
    Publication,
    SavedRequest,
)


class PullRequestRepositoryPort(Protocol):
    def add(self, run_id: UUID, commit: str) -> None: ...

    def unfinished(self) -> list[Publication]: ...

    def save_published(
        self, publication: Publication, found: PullRequest, at: datetime
    ) -> None: ...

    def save_ended(self, run_id: UUID, found: PullRequest | None) -> None: ...

    def save_problem(self, run_id: UUID, commit: str, exc: RemoteError | VcsError) -> None: ...

    def forget_conflict_fix(self, run_id: UUID) -> None: ...

    def drop_approval(self, run_id: UUID) -> None: ...

    def stop_merge(self, run_id: UUID) -> None: ...

    def request_of(self, run_id: UUID) -> SavedRequest | None: ...
