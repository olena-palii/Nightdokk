from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from threading import Thread

from nightdokk.app.containers_in_use import ContainersInUse
from nightdokk.app.session_turns import SessionTurns
from nightdokk.core.connection import ConnectionsPort
from nightdokk.core.models import Session
from nightdokk.core.ports import ClockPort, ExecutionNodePort, VcsPort
from nightdokk.core.session_files import SessionFilesPort

type Spawn = Callable[[Callable[[], None]], None]


def in_thread(job: Callable[[], None]) -> None:
    Thread(target=job, daemon=True).start()


@dataclass(frozen=True)
class SessionStorage:
    workspaces: Path
    artifacts: Path
    max_events: int
    max_stream_bytes: int

    @property
    def sign_in_marks(self) -> Path:
        return self.workspaces.parent / "sign-ins"

    def workspace(self, session: Session) -> Path:
        return self.workspaces / str(session.workspace_id) / "workspace"


@dataclass(frozen=True)
class SessionHost:
    execution: ExecutionNodePort
    vcs: VcsPort
    files: SessionFilesPort
    clock: ClockPort
    storage: SessionStorage
    spawn: Spawn
    connections: ConnectionsPort
    in_use: ContainersInUse = field(default_factory=ContainersInUse)
    turns: SessionTurns = field(default_factory=SessionTurns)
