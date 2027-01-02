import logging
from dataclasses import dataclass, field
from pathlib import Path
from uuid import UUID, uuid4

from nightdokk.core.models import Project, ProjectTheme, WorktreeStatus
from nightdokk.core.ports import (
    ClockPort,
    DuplicateProjectNameError,
    ProjectRepositoryPort,
    VcsError,
    VcsPort,
)

_logger = logging.getLogger(__name__)


class InvalidProjectPathError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class CreateProjectCommand:
    name: str
    repo_path: Path
    worktrees_root: Path | None = None
    default_branch: str = "main"
    theme: ProjectTheme = field(default_factory=ProjectTheme)


class ProjectService:
    def __init__(
        self,
        *,
        projects: ProjectRepositoryPort,
        vcs: VcsPort,
        clock: ClockPort,
    ) -> None:
        self._projects = projects
        self._vcs = vcs
        self._clock = clock

    def create_project(self, cmd: CreateProjectCommand) -> Project:
        if not cmd.repo_path.is_absolute() or not self._vcs.is_folder(cmd.repo_path):
            raise InvalidProjectPathError(
                f"repo_path must be an existing absolute directory: {cmd.repo_path}"
            )
        if cmd.worktrees_root is not None and (
            not cmd.worktrees_root.is_absolute() or not self._vcs.is_folder(cmd.worktrees_root)
        ):
            raise InvalidProjectPathError(
                f"worktrees_root must be an existing absolute directory: {cmd.worktrees_root}"
            )

        try:
            self._vcs.list_worktrees(cmd.repo_path, cmd.worktrees_root)
        except VcsError as exc:
            raise InvalidProjectPathError(str(exc)) from exc

        project = Project(
            id=uuid4(),
            name=cmd.name,
            repo_path=cmd.repo_path,
            worktrees_root=cmd.worktrees_root,
            default_branch=cmd.default_branch,
            theme=cmd.theme,
            created_at=self._clock.now(),
        )
        self._projects.create_project(project)
        return project

    def ensure_project(self, name: str, repo_path: Path) -> Project:
        projects = self._projects.list_projects()
        existing = next((project for project in projects if project.repo_path == repo_path), None)
        if existing is not None:
            return existing
        return self.create_project(CreateProjectCommand(name=name, repo_path=repo_path))

    def list_projects(self) -> list[Project]:
        return self._projects.list_projects()

    def get_project(self, project_id: UUID) -> Project:
        return self._projects.get_project(project_id)

    def delete_project(self, project_id: UUID) -> None:
        self._projects.delete_project(project_id)

    def worktree_statuses(self, project_id: UUID) -> list[WorktreeStatus]:
        project = self._projects.get_project(project_id)
        return self._vcs.worktree_statuses(project.repo_path, project.worktrees_root)

    def register_home(self, home: Path) -> None:
        try:
            self.ensure_project("Nightdokk", home)
        except (InvalidProjectPathError, DuplicateProjectNameError, OSError):
            _logger.exception("Nightdokk could not register its own repository as a project")
