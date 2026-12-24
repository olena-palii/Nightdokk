from typing import Protocol
from uuid import UUID

from nightdokk.features.issues.models import Decision, Issue


class IssueRepositoryPort(Protocol):
    def run_exists(self, run_id: UUID) -> bool: ...

    def list_for_run(self, run_id: UUID) -> list[Issue]: ...

    def add(self, issue: Issue) -> None: ...

    def set_decision(self, issue_id: UUID, decision: Decision) -> Issue | None: ...
