from dataclasses import dataclass
from datetime import datetime
from uuid import UUID


@dataclass(frozen=True)
class Approval:
    run_id: UUID
    commit: str
    number: int
    url: str
    waiting_since: datetime
    without_checks: bool
