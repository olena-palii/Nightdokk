from datetime import datetime
from typing import Literal, Protocol
from uuid import UUID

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


class ActionRepositoryPort(Protocol):
    def save_closing(self, session_id: UUID, kind: Closing, at: datetime) -> None: ...

    def save_ending(
        self, session_id: UUID, container_id: str, ending: Ending, at: datetime
    ) -> None: ...

    def waiting_ending(self, session_id: UUID) -> Ending: ...

    def carried_out(self, session_id: UUID, at: datetime) -> None: ...

    def waiting_sessions(self) -> list[UUID]: ...
