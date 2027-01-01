from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from uuid import UUID

from nightdokk.core.pull_request_checks import Judgement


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
class Published:
    run_id: UUID
    number: int
    commit: str
    folder: Path
    base: str
    published_at: datetime
    judgement: Judgement | None
    read_at: datetime | None
