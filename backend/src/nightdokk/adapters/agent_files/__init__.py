from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Protocol


@dataclass(frozen=True)
class ReadOnlyFile:
    path: PurePosixPath
    content: str


@dataclass(frozen=True)
class EmptyFolder:
    path: PurePosixPath


type LockedPath = ReadOnlyFile | EmptyFolder


@dataclass(frozen=True)
class StateVolume:
    name: str
    folder: PurePosixPath


class AgentFilesPort(Protocol):
    state: StateVolume

    def locked_paths(self) -> tuple[LockedPath, ...]: ...

    def workspace_problem(self, workspace: Path) -> str | None: ...
