from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from nightdokk.app.session_host import SessionHost
from nightdokk.core.models import Project, Session
from nightdokk.core.ports import VcsPort


class UnknownSourceRefError(ValueError):
    pass


@dataclass(frozen=True)
class CloneSource:
    path: Path


@dataclass(frozen=True)
class SharedWorkspace:
    previous: UUID
    save_taking_over: Callable[[Session], None]


def worktree_path(vcs: VcsPort, project: Project, source_ref: str) -> Path:
    selected = [
        tree
        for tree in vcs.list_worktrees(project.repo_path, project.worktrees_root)
        if str(tree.path) == source_ref or tree.branch == source_ref
    ]
    if len(selected) != 1:
        raise UnknownSourceRefError(
            f"Expected one discovered worktree for source ref {source_ref!r}"
        )
    path = selected[0].path
    if not vcs.can_read_folder(path):
        raise UnknownSourceRefError(f"Cannot read the worktree folder {path}")
    return path


def prepare_workspace(
    host: SessionHost, source: CloneSource | SharedWorkspace, session: Session
) -> None:
    workspace = host.storage.workspace(session)
    if isinstance(source, CloneSource):
        host.vcs.create_isolated_clone(source.path, session.branch_name, workspace)
        return
    if not host.vcs.is_folder(workspace):
        raise RuntimeError(f"Run workspace is missing: {workspace}")
    host.files.copy_artifacts(source.previous, session.id)


class UnsafeWorkspaceError(RuntimeError):
    pass
