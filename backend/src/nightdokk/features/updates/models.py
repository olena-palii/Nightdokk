from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

UpdateState = Literal[
    "checking",
    "up_to_date",
    "behind",
    "diverged",
    "local_changes",
    "no_remote",
    "check_failed",
    "unknown_version",
]


class MissingCommit(BaseModel):
    model_config = ConfigDict(frozen=True)

    commit: str
    short_commit: str
    title: str


class UpdateStatus(BaseModel):
    model_config = ConfigDict(frozen=True)

    state: UpdateState
    commit: str | None = None
    short_commit: str | None = None
    has_local_changes: bool = False
    ahead: int = 0
    behind: int = 0
    missing: tuple[MissingCommit, ...] = ()
    checked_at: datetime | None = None
