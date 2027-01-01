from datetime import datetime
from typing import Protocol
from uuid import UUID

from nightdokk.features.run_copies.models import RunStart


class RunCopyRepositoryPort(Protocol):
    def project_of(self, run_id: UUID) -> UUID | None: ...

    def starts(self) -> list[RunStart]: ...

    def save_fetched(self, run_id: UUID, at: datetime) -> None: ...
