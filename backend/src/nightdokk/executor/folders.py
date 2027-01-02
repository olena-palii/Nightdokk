import fcntl
import logging
import shutil
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import IO
from uuid import UUID

from nightdokk.adapters.gitleaks import SEARCH_FOLDER
from nightdokk.executor.errors import NotReadyError
from nightdokk.executor.git_messages import Place, ProjectFolder, ProjectPlace

_TRY_AGAIN_SECONDS = 0.1
_logger = logging.getLogger(__name__)


def _is_locked(lock: IO[str]) -> bool:
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return False
    return True


def _delete_or_report(folder: Path) -> None:
    try:
        shutil.rmtree(folder)
    except OSError:
        _logger.exception("The texts of a search for secrets could not be deleted: %s", folder)


@dataclass(frozen=True)
class DataFolder:
    root: Path

    @property
    def sessions(self) -> Path:
        return self.root / "sessions"

    @property
    def artifacts(self) -> Path:
        return self.root / "artifacts"

    @property
    def uploads(self) -> Path:
        return self.root / "uploads"

    @property
    def searches(self) -> Path:
        return self.root / "searches"

    @contextmanager
    def held(self, keep_waiting: Callable[[float], None]) -> Generator[None]:
        self.root.mkdir(parents=True, exist_ok=True)
        with (self.root / "executor.lock").open("w") as lock:
            while not _is_locked(lock):
                keep_waiting(_TRY_AGAIN_SECONDS)
            if self.uploads.exists():
                shutil.rmtree(self.uploads)
            for cut_off in self.searches.glob(f"{SEARCH_FOLDER}*"):
                _delete_or_report(cut_off)
            for folder in (self.sessions, self.artifacts, self.uploads, self.searches):
                folder.mkdir(exist_ok=True)
            yield

    def workspace(self, place: Place) -> Path:
        owners = self.sessions if place.kind == "session" else self.sessions / "checks"
        return owners / str(place.id) / "workspace"

    def artifacts_of(self, place: Place) -> Path:
        if place.kind == "session":
            return self.artifacts / str(place.id)
        return self.sessions / "checks" / str(place.id) / "artifacts"

    def sign_in_mark(self, provider: str) -> Path:
        return self.root / "sign-ins" / provider

    def project_copy(self, project: UUID) -> Path:
        return self.root / "projects" / str(project)


@dataclass(frozen=True)
class OwnersFolder:
    path: Path
    worktrees: Path | None


class ProjectFolders:
    def __init__(self, data: DataFolder) -> None:
        self._data = data
        self._owners: dict[UUID, OwnersFolder] = {}

    def remember(self, project: ProjectFolder) -> None:
        worktrees = None if project.worktrees is None else Path(project.worktrees)
        self._owners[project.project] = OwnersFolder(Path(project.folder), worktrees)

    def owners(self, project: UUID) -> OwnersFolder:
        found = self._owners.get(project)
        if found is None:
            raise NotReadyError(f"The server has not named the folder of project {project}")
        return found

    def find(self, project: ProjectPlace) -> Path:
        if project.folder == "copy":
            return self._data.project_copy(project.id)
        return self.owners(project.id).path
