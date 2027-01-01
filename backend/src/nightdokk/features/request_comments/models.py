from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class Watched:
    run_id: UUID
    number: int
    url: str


@dataclass(frozen=True)
class SentComment:
    key: int
    comment: str
    thread: str | None
    url: str
    session_id: UUID
