from datetime import datetime
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field

from nightdokk.api.errors import http_errors
from nightdokk.app.projects import (
    CreateProjectCommand,
    InvalidProjectPathError,
    ProjectService,
)
from nightdokk.core.models import Project, ProjectTheme, WorktreeStatus
from nightdokk.core.ports import (
    DuplicateProjectNameError,
    ProjectInUseError,
    ProjectNotFoundError,
    VcsError,
)


class CreateProjectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    repo_path: str = Field(min_length=1)
    worktrees_root: str | None = None
    default_branch: str = Field(default="main", min_length=1)
    theme: ProjectTheme = ProjectTheme()


class ProjectResponse(BaseModel):
    id: UUID
    name: str
    repo_path: str
    worktrees_root: str | None
    default_branch: str
    theme: ProjectTheme
    created_at: datetime

    @classmethod
    def from_domain(cls, project: Project) -> "ProjectResponse":
        return cls(
            id=project.id,
            name=project.name,
            repo_path=str(project.repo_path),
            worktrees_root=str(project.worktrees_root)
            if project.worktrees_root is not None
            else None,
            default_branch=project.default_branch,
            theme=project.theme,
            created_at=project.created_at,
        )


class WorktreeResponse(BaseModel):
    path: str
    branch: str | None
    head_sha: str
    is_dirty: bool

    @classmethod
    def from_domain(cls, worktree: WorktreeStatus) -> "WorktreeResponse":
        return cls(
            path=str(worktree.path),
            branch=worktree.branch,
            head_sha=worktree.head_sha,
            is_dirty=worktree.is_dirty,
        )


def build_projects_router(service: ProjectService) -> APIRouter:
    router = APIRouter(prefix="/api/projects", tags=["projects"])

    @router.post("", response_model=ProjectResponse, status_code=201)
    def create_project(body: CreateProjectRequest) -> ProjectResponse:
        cmd = CreateProjectCommand(
            name=body.name,
            repo_path=Path(body.repo_path),
            worktrees_root=Path(body.worktrees_root) if body.worktrees_root is not None else None,
            default_branch=body.default_branch,
            theme=body.theme,
        )
        with http_errors((InvalidProjectPathError, 400), (DuplicateProjectNameError, 409)):
            project = service.create_project(cmd)
        return ProjectResponse.from_domain(project)

    @router.get("", response_model=list[ProjectResponse])
    def list_projects() -> list[ProjectResponse]:
        return [ProjectResponse.from_domain(project) for project in service.list_projects()]

    @router.get("/{project_id}", response_model=ProjectResponse)
    def get_project(project_id: UUID) -> ProjectResponse:
        with http_errors((ProjectNotFoundError, 404)):
            project = service.get_project(project_id)
        return ProjectResponse.from_domain(project)

    @router.delete("/{project_id}", status_code=204)
    def delete_project(project_id: UUID) -> Response:
        with http_errors((ProjectNotFoundError, 404), (ProjectInUseError, 409)):
            service.delete_project(project_id)
        return Response(status_code=204)

    @router.get("/{project_id}/worktrees", response_model=list[WorktreeResponse])
    def list_worktrees(project_id: UUID) -> list[WorktreeResponse]:
        with http_errors((ProjectNotFoundError, 404), (VcsError, 409)):
            worktrees = service.worktree_statuses(project_id)
        return [WorktreeResponse.from_domain(wt) for wt in worktrees]

    return router
