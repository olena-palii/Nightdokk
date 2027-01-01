from typing import Protocol
from uuid import UUID


class RequestAnswersRepositoryPort(Protocol):
    def continue_without_checks(self, run_id: UUID, commit: str) -> bool: ...

    def check_again(self, run_id: UUID, commit: str) -> bool: ...

    def fix_conflict(self, run_id: UUID, commit: str) -> bool: ...
