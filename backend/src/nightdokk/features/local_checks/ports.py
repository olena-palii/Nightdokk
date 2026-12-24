from typing import Protocol
from uuid import UUID

from nightdokk.features.local_checks.models import PendingCheck


class CheckRepositoryPort(Protocol):
    def is_checked(self, run_id: UUID) -> bool: ...

    def pending_checks(self) -> list[PendingCheck]: ...

    def record_verdict(self, run_id: UUID, commit: str, *, passed: bool) -> None: ...
