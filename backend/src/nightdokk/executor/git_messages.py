from typing import Literal

from pydantic import Field

from nightdokk.executor.fields import Commit, Id, Limit, Message


class Place(Message):
    kind: Literal["session", "check"]
    id: Id


class ProjectFolder(Message):
    project: Id
    folder: str = Field(description="A path on the computer of this executor")
    worktrees: str | None = Field(description="A path on the computer of this executor")


class ProjectId(Message):
    project: Id = Field(description="Its folder that the owner chose")


class ProjectPlace(Message):
    id: Id
    folder: Literal["owner", "copy"] = Field(
        description="The folder that the owner chose, or the copy that the executor keeps"
    )


class ProjectQuestion(Message):
    project: ProjectPlace


class FolderPath(Message):
    path: str = Field(description="A path on the computer of this executor")


class FolderAnswer(Message):
    exists: bool
    readable: bool


class Worktree(Message):
    path: str = Field(description="A path on the computer of this executor")
    branch: str | None
    head: Commit


class Worktrees(Message):
    worktrees: tuple[Worktree, ...]


class WorktreeState(Worktree):
    is_dirty: bool


class WorktreeStates(Message):
    worktrees: tuple[WorktreeState, ...]


class CloneOrder(Message):
    project: ProjectPlace
    worktree: str | None = Field(
        description="A path on the computer of this executor, of a listed worktree of the owner"
    )
    branch: str
    workspace: Place


class CommitCloneOrder(Message):
    project: ProjectPlace
    commit: Commit
    workspace: Place


class WorkspaceBranch(Message):
    project: ProjectPlace
    workspace: Place
    branch: str


class BranchFetch(WorkspaceBranch):
    checked: Commit | None


class BranchFetched(Message):
    changed: bool
    head: Commit


class BranchHead(Message):
    head: Commit


class SecretSearch(WorkspaceBranch):
    limit: Limit = Field(description="The answer has at most so many secrets")


class FoundSecret(Message):
    rule: str
    where: str


class SecretReport(Message):
    head: Commit = Field(description="The commit that was searched")
    secrets: tuple[FoundSecret, ...]


class WorkspaceId(Message):
    workspace: Place


class WorkspaceFolder(Message):
    exists: bool
    folder: str | None = Field(description="A path to show, if it is a folder")


class ChangesAnswer(Message):
    found: bool


class RemoteUrl(Message):
    url: str | None


class FileNames(Message):
    names: tuple[str, ...]


class BranchPushOrder(Message):
    project: ProjectPlace
    url: str
    branch: str
    commit: Commit


class PushAnswer(Message):
    pushed: bool


class ProjectCommit(Message):
    project: ProjectPlace
    commit: Commit


class Subjects(Message):
    subjects: tuple[str, ...]


class WorkQuestion(ProjectCommit):
    base: str


class WorkAnswer(Message):
    has_work: bool


class CopyOrder(Message):
    project: Id = Field(description="Its copy is made or brought up to date")
    url: str
    base: str


class BaseOrder(Message):
    project: Id = Field(description="Its copy has the base")
    base: str
    known: Commit = Field(description="The file has only the commits that this one lacks")
    session: Id = Field(description="The file goes into its artifacts")
    name: str


class BaseAnswer(Message):
    made: bool = Field(description="False when there is nothing newer")


class TextToSearch(Message):
    where: str
    text: str
    path: str | None


class TextSearch(Message):
    texts: tuple[TextToSearch, ...]


class FoundSecrets(Message):
    secrets: tuple[FoundSecret, ...]
