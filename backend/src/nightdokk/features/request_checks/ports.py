from datetime import datetime
from typing import Protocol
from uuid import UUID

from nightdokk.core.ports import VcsError
from nightdokk.core.pull_request_checks import Judgement
from nightdokk.core.pull_requests import RemoteError
from nightdokk.features.request_checks.models import Published


class RequestChecksRepositoryPort(Protocol):
    def published(self) -> list[Published]: ...

    def save_judgement(self, published: Published, judgement: Judgement, at: datetime) -> None: ...

    def want_recheck(self, published: Published, judgement: Judgement) -> None: ...

    def save_reopening(self, published: Published) -> bool: ...

    def save_started_again(self, published: Published, at: datetime) -> None: ...

    def save_base_fetched(self, run_id: UUID) -> None: ...

    def save_problem(self, run_id: UUID, commit: str, exc: RemoteError | VcsError) -> None: ...
