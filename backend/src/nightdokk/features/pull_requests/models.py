from dataclasses import dataclass
from pathlib import Path
from uuid import UUID


@dataclass(frozen=True)
class Publication:
    run_id: UUID
    branch: str
    commit: str
    folder: Path
    base: str
    cancelled: bool
    url: str | None


@dataclass(frozen=True)
class SavedRequest:
    folder: Path
    base: str
    state: str | None
    wanted: str | None
