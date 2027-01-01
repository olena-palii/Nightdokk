import os
import shutil
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO
from uuid import UUID, uuid4

from nightdokk.adapters.artifact_copies import copy_artifacts
from nightdokk.core.session_files import SavedAttachment, check_attachment_name


def _without_symlinks(path: str, flags: int) -> int:
    return os.open(path, flags | os.O_NOFOLLOW, 0o600)


def _open_regular_file(directory: Path, relative_path: str) -> BinaryIO:
    parts = Path(relative_path).parts
    parent = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for part in parts[:-1]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
            os.close(parent)
            parent = child
        fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise OSError("Artifact content must be a regular file")
            return os.fdopen(fd, "rb")
        except BaseException:
            os.close(fd)
            raise
    finally:
        os.close(parent)


@dataclass(frozen=True)
class LocalSessionFiles:
    workspaces: Path
    artifacts: Path

    def _artifacts_of(self, session_id: UUID) -> Path:
        return self.artifacts / str(session_id)

    def create_folders(self, session_id: UUID) -> None:
        (self.workspaces / str(session_id)).mkdir()
        self._artifacts_of(session_id).mkdir()

    def copy_artifacts(self, source: UUID, target: UUID) -> None:
        copy_artifacts(self._artifacts_of(source), self._artifacts_of(target))

    def open_artifact(self, session_id: UUID, relative_path: str) -> BinaryIO:
        return _open_regular_file(self._artifacts_of(session_id), relative_path)

    def save_attachment(self, session_id: UUID, name: str, content: bytes) -> SavedAttachment:
        check_attachment_name(name)
        attachment_id = uuid4()
        relative = f"{attachment_id}-{name}"
        with open(
            self._artifacts_of(session_id) / relative, "xb", opener=_without_symlinks
        ) as output:
            output.write(content)
        return SavedAttachment(attachment_id, relative, f"/artifacts/{relative}")

    def remove_attachment(self, session_id: UUID, relative_path: str) -> None:
        (self._artifacts_of(session_id) / relative_path).unlink(missing_ok=True)

    def delete_artifacts(self, session_id: UUID) -> None:
        artifacts = self._artifacts_of(session_id)
        if artifacts.is_dir() and not artifacts.is_symlink():
            shutil.rmtree(artifacts)

    @property
    def _checks(self) -> Path:
        return self.workspaces / "checks"

    def start_check(self, check_id: UUID) -> Path:
        self._checks.mkdir(exist_ok=True)
        for leftover in self._checks.iterdir():
            shutil.rmtree(leftover)
        return self._checks / str(check_id) / "workspace"

    def create_check_artifacts(self, check_id: UUID) -> Path:
        artifacts = self._checks / str(check_id) / "artifacts"
        artifacts.mkdir()
        return artifacts

    def delete_check(self, check_id: UUID) -> None:
        folder = self._checks / str(check_id)
        if folder.exists():
            shutil.rmtree(folder)
