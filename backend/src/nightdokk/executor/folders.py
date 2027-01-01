import shutil
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from nightdokk.executor.errors import NotReadyError
from nightdokk.executor.git_messages import Place, ProjectFolder, ProjectPlace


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

    def create(self) -> None:
        if self.uploads.exists():
            shutil.rmtree(self.uploads)
        for folder in (self.sessions, self.artifacts, self.uploads):
            folder.mkdir(parents=True, exist_ok=True)

    def workspace(self, place: Place) -> Path:
        owners = self.sessions if place.kind == "session" else self.sessions / "checks"
        return owners / str(place.id) / "workspace"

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
