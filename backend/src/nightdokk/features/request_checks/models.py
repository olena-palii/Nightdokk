from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal
from uuid import UUID

from nightdokk.core.pull_request_checks import Judgement


@dataclass(frozen=True)
class Published:
    run_id: UUID
    number: int
    commit: str
    url: str
    folder: Path
    base: str
    waiting_since: datetime
    judgement: Judgement | None
    read_at: datetime | None
    recheck: Literal["wanted", "reopening"] | None
    was_rerun: bool
    fixes_conflict: bool
