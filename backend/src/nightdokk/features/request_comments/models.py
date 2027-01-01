from dataclasses import dataclass
from pathlib import Path
from uuid import UUID


@dataclass(frozen=True)
class Watched:
    run_id: UUID
    number: int
    folder: Path


@dataclass(frozen=True)
class SentComment:
    key: int
    comment: str
    thread: str | None
    url: str
    session_id: UUID
