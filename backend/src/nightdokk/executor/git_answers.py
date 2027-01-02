from collections.abc import Callable
from pathlib import Path
from typing import Any

from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.models import WorktreeInfo, WorktreeStatus
from nightdokk.core.ports import VcsError
from nightdokk.executor.channel import Call, Handler
from nightdokk.executor.errors import sendable
from nightdokk.executor.folders import DataFolder, ProjectFolders
from nightdokk.executor.git_messages import (
    AddedText,
    BranchFetch,
    BranchFetched,
    BranchHead,
    ChangesAnswer,
    CloneOrder,
    CommitCloneOrder,
    FileNames,
    FolderAnswer,
    FolderPath,
    ProjectFolder,
    ProjectId,
    ProjectQuestion,
    RemoteUrl,
    WorkspaceBranch,
    WorkspaceFolder,
    WorkspaceId,
    Worktree,
    Worktrees,
    WorktreeState,
    WorktreeStates,
)
from nightdokk.executor.handlers import answering, sending
from nightdokk.executor.messages import Nothing


def _shown(tree: WorktreeInfo | WorktreeStatus) -> dict[str, Any]:
    return {"path": str(tree.path), "branch": tree.branch, "head": tree.head_sha}


def _can_be_sent(tree: WorktreeInfo | WorktreeStatus) -> bool:
    return sendable(str(tree.path)) == str(tree.path)


def _says_yes(question: Callable[[Path], bool], path: Path) -> bool:
    try:
        return question(path)
    except (OSError, ValueError):
        return False


class GitAnswers:
    def __init__(self, git_binary: Path, data: DataFolder, projects: ProjectFolders) -> None:
        self._vcs = GitVcsAdapter(git_binary)
        self._data = data
        self._projects = projects

    @property
    def handlers(self) -> tuple[Handler[Any, Any], ...]:
        return (
            answering("project.set_folder", ProjectFolder, Nothing, self._set_folder),
            answering("folder.look", FolderPath, FolderAnswer, self._look_at_folder),
            answering("git.list_worktrees", ProjectId, Worktrees, self._list_worktrees),
            answering("git.worktree_statuses", ProjectId, WorktreeStates, self._worktree_statuses),
            answering("git.create_clone", CloneOrder, Nothing, self._create_clone),
            answering("git.clone_commit", CommitCloneOrder, Nothing, self._clone_commit),
            answering("git.fetch_branch", BranchFetch, BranchFetched, self._fetch_branch),
            sending("git.added_by_branch", WorkspaceBranch, BranchHead, self._added_by_branch),
            answering("git.remote_url", ProjectQuestion, RemoteUrl, self._remote_url),
            answering("git.manifest_names", ProjectQuestion, FileNames, self._manifest_names),
            answering("workspace.look", WorkspaceId, WorkspaceFolder, self._look_at_workspace),
            answering(
                "workspace.has_uncommitted_changes",
                WorkspaceId,
                ChangesAnswer,
                self._has_uncommitted_changes,
            ),
            answering("workspace.remove", WorkspaceId, Nothing, self._remove_workspace),
        )

    def _set_folder(self, project: ProjectFolder) -> Nothing:
        self._projects.remember(project)
        return Nothing()

    def _look_at_folder(self, folder: FolderPath) -> FolderAnswer:
        path = Path(folder.path)
        return FolderAnswer(
            exists=_says_yes(self._vcs.is_folder, path),
            readable=_says_yes(self._vcs.can_read_folder, path),
        )

    def _list_worktrees(self, question: ProjectId) -> Worktrees:
        owners = self._projects.owners(question.project)
        found = self._vcs.list_worktrees(owners.path, owners.worktrees)
        return Worktrees(
            worktrees=tuple(Worktree(**_shown(tree)) for tree in found if _can_be_sent(tree))
        )

    def _worktree_statuses(self, question: ProjectId) -> WorktreeStates:
        owners = self._projects.owners(question.project)
        found = self._vcs.worktree_statuses(owners.path, owners.worktrees)
        return WorktreeStates(
            worktrees=tuple(
                WorktreeState(**_shown(tree), is_dirty=tree.is_dirty)
                for tree in found
                if _can_be_sent(tree)
            )
        )

    def _source_of(self, order: CloneOrder) -> Path:
        if order.worktree is None:
            return self._projects.find(order.project)
        if order.project.folder == "copy":
            raise VcsError("Only the folder that the owner chose has worktrees")
        owners = self._projects.owners(order.project.id)
        for tree in self._vcs.list_worktrees(owners.path, owners.worktrees):
            if str(tree.path) == order.worktree:
                return tree.path
        raise VcsError(f"Not a worktree of the project: {order.worktree}")

    def _create_clone(self, order: CloneOrder) -> Nothing:
        workspace = self._data.workspace(order.workspace)
        self._vcs.create_isolated_clone(self._source_of(order), order.branch, workspace)
        return Nothing()

    def _clone_commit(self, order: CommitCloneOrder) -> Nothing:
        workspace = self._data.workspace(order.workspace)
        self._vcs.clone_commit(self._projects.find(order.project), order.commit, workspace)
        return Nothing()

    def _fetch_branch(self, order: BranchFetch) -> BranchFetched:
        fetched = self._vcs.fetch_branch(
            self._projects.find(order.project),
            self._data.workspace(order.workspace),
            order.branch,
            order.checked,
        )
        return BranchFetched(changed=fetched.changed, head=fetched.head)

    def _added_by_branch(self, question: WorkspaceBranch, call: Call) -> BranchHead:
        added = self._vcs.added_by_branch(
            self._projects.find(question.project),
            self._data.workspace(question.workspace),
            question.branch,
            call.is_stopped,
        )
        for text in added.texts:
            if call.is_stopped():
                raise VcsError("The server stopped reading what the branch adds")
            line = AddedText(where=text.where, text=text.text, path=text.path)
            call.send_line(line.model_dump_json())
        return BranchHead(head=added.head)

    def _remote_url(self, question: ProjectQuestion) -> RemoteUrl:
        return RemoteUrl(url=self._vcs.remote_url(self._projects.find(question.project)))

    def _manifest_names(self, question: ProjectQuestion) -> FileNames:
        found = self._vcs.manifest_names(self._projects.find(question.project))
        return FileNames(names=tuple(sorted(found)))

    def _look_at_workspace(self, question: WorkspaceId) -> WorkspaceFolder:
        workspace = self._data.workspace(question.workspace)
        return WorkspaceFolder(
            exists=self._vcs.has_workspace(workspace),
            folder=str(workspace) if self._vcs.is_folder(workspace) else None,
        )

    def _has_uncommitted_changes(self, question: WorkspaceId) -> ChangesAnswer:
        workspace = self._data.workspace(question.workspace)
        return ChangesAnswer(found=self._vcs.has_uncommitted_changes(workspace))

    def _remove_workspace(self, order: WorkspaceId) -> Nothing:
        workspace = self._data.workspace(order.workspace)
        if self._vcs.has_workspace(workspace):
            self._vcs.remove_workspace(workspace)
        return Nothing()
