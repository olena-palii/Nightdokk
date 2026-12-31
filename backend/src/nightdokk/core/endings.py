from typing import Literal

from nightdokk.core.models import DomainModel, PausedLimitInfo, StopKind
from nightdokk.core.state_machine import SessionState

type Closing = Literal["cancel", "archive"]


class Ending(DomainModel):
    state: Literal[
        SessionState.WAITING_INPUT,
        SessionState.PAUSED_LIMIT,
        SessionState.COMPLETED,
        SessionState.FAILED,
    ]
    error: str | None = None
    stop: StopKind | None = None
    paused: PausedLimitInfo | None = None
    question_id: int | None = None

    @property
    def kind(self) -> Literal["end", "failure", "pause"]:
        if self.state == SessionState.FAILED:
            return "failure"
        return "pause" if self.state == SessionState.PAUSED_LIMIT else "end"
