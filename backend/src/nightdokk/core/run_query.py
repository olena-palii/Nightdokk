from dataclasses import dataclass
from typing import Literal
from uuid import UUID


@dataclass(frozen=True)
class RunQuery:
    limit: int
    project_id: UUID | None = None
    before: UUID | None = None
    kind: Literal["session", "workflow"] | None = None
    asking: bool = False
