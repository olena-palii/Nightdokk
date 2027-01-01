from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Protocol
from uuid import UUID


def check_attachment_name(name: str) -> None:
    if Path(name).name != name or name in {"", ".", ".."}:
        raise ValueError("Upload name must be a filename")


@dataclass(frozen=True)
class SavedAttachment:
    id: UUID
    relative_path: str
    agent_path: str


class SessionFilesPort(Protocol):
    def create_folders(self, session_id: UUID) -> None: ...

    def copy_artifacts(self, source: UUID, target: UUID) -> None: ...

    def open_artifact(self, session_id: UUID, relative_path: str) -> BinaryIO: ...

    def save_attachment(self, session_id: UUID, name: str, content: bytes) -> SavedAttachment: ...

    def remove_attachment(self, session_id: UUID, relative_path: str) -> None: ...

    def delete_artifacts(self, session_id: UUID) -> None: ...

    def start_check(self, check_id: UUID) -> Path: ...

    def create_check_artifacts(self, check_id: UUID) -> Path: ...

    def delete_check(self, check_id: UUID) -> None: ...
