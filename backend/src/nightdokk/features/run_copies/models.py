from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from uuid import UUID


@dataclass(frozen=True)
class RunStart:
    run_id: UUID
    project_id: UUID
    owners_folder: Path
    base: str
    fetched_at: datetime | None
