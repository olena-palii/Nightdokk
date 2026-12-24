from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class TaggedSessionUsage:
    tag: str
    snapshot_id: UUID
    completed: bool
    duration_seconds: float | None
    input_tokens: int
    output_tokens: int


@dataclass(frozen=True)
class TagAnalytics:
    tag: str
    session_count: int
    completion_rate: float | None
    median_duration_seconds: float | None
    median_input_tokens: float | None
    median_output_tokens: float | None
    total_input_tokens: int
    total_output_tokens: int
    snapshot_ids: list[UUID]
