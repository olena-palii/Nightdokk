import base64
from dataclasses import dataclass
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import EncodedBytes, Field, NonNegativeInt
from pydantic.types import EncoderProtocol

from nightdokk.core.models import CommitSha, DomainModel
from nightdokk.core.pull_requests import RemoteProblem

MAX_LINE_BYTES = 8 * 1024 * 1024
MAX_FILE_PIECE_BYTES = 1024 * 1024


class _Base64(EncoderProtocol):
    @classmethod
    def decode(cls, data: bytes) -> bytes:
        return base64.b64decode(data, validate=True)

    @classmethod
    def encode(cls, value: bytes) -> bytes:
        return base64.b64encode(value)

    @classmethod
    def get_json_format(cls) -> str:
        return "base64"


Content = Annotated[bytes, EncodedBytes(encoder=_Base64)]


class Message(DomainModel):
    pass


type ErrorKind = Literal[
    "node_timeout",
    "node_unavailable",
    "no_such_container",
    "branch_moved",
    "vcs",
    "remote",
    "disk_full",
    "invalid_request",
    "not_supported",
    "failed",
]


class Hello(Message):
    protocol: Literal[1] = Field(description="Goes up with every change of a message")
    node: UUID


class HelloMessage(Message):
    hello: Hello


class RequestMessage(Message):
    id: NonNegativeInt
    method: str
    params: dict[str, object]


class CancelMessage(Message):
    cancel: NonNegativeInt = Field(description="The id of a request. Its answer still comes")


class ResultMessage(Message):
    id: NonNegativeInt
    result: dict[str, object]


class LinePiece(Message):
    index: NonNegativeInt
    text: str
    is_last: bool = Field(description="False while more pieces of the same line follow")


class LineMessage(Message):
    id: NonNegativeInt
    line: LinePiece


class Failure(Message):
    kind: ErrorKind
    message: str
    problem: RemoteProblem | None = Field(description="Only for the kind remote")


class FailureMessage(Message):
    id: NonNegativeInt
    error: Failure


class Nothing(Message):
    pass


class LineCount(Message):
    lines: NonNegativeInt


class Echo(Message):
    lines: tuple[str, ...]
    repeat: NonNegativeInt


class Place(Message):
    kind: Literal["session", "check"]
    id: UUID


class ContainerId(Message):
    container: str


class ContainerOrder(Message):
    attempt: UUID = Field(description="New for each start, the same when a create is repeated")
    owner: Place = Field(description="Its artifacts are mounted")
    workspace: Place = Field(description="The session whose clone is mounted, or the check")
    image: str
    command: tuple[str, ...]
    provider: str | None
    hosts: tuple[str, ...]
    needs_graphics: bool


class ContainerState(Message):
    id: str
    attempt: UUID | None
    session: UUID
    running: bool
    started: bool
    network_open: bool
    exit_code: int | None


class ContainerStates(Message):
    containers: tuple[ContainerState, ...]


class RefusedHost(Message):
    host: str
    count: NonNegativeInt


class RefusedHosts(Message):
    hosts: tuple[RefusedHost, ...]
    more_hosts: NonNegativeInt


class NetworkReport(Message):
    blocked: RefusedHosts | None


class LogRequest(Message):
    container: str
    after: NonNegativeInt = Field(description="Lines to leave out at the start")
    follow: bool
    max_bytes: NonNegativeInt | None


class Ceiling(Message):
    cpus: NonNegativeInt
    memory_bytes: NonNegativeInt


class LoadReading(Message):
    container: str
    session: UUID
    cpu_nanos: NonNegativeInt
    taken_nanos: NonNegativeInt
    memory_bytes: NonNegativeInt


class Load(Message):
    ceiling: Ceiling
    readings: tuple[LoadReading, ...]


class WorkspaceQuestion(Message):
    provider: str
    workspace: Place


class WorkspaceAnswer(Message):
    problem: str | None


class LimitsQuestion(Message):
    provider: str
    image: str
    hosts: tuple[str, ...]
    command: tuple[str, ...]
    input_lines: tuple[str, ...]


class Availability(Message):
    available: bool


class ImageName(Message):
    image: str


class ImageAnswer(Message):
    found: bool | None


class FreeSpace(Message):
    free_bytes: NonNegativeInt


class ProjectFolder(Message):
    project: UUID
    folder: str = Field(description="A path on the computer of this executor")
    worktrees: str | None = Field(description="A path on the computer of this executor")


class ProjectId(Message):
    project: UUID


class FolderPath(Message):
    path: str = Field(description="A path on the computer of this executor")


class FolderAnswer(Message):
    exists: bool
    readable: bool


class Worktree(Message):
    path: str = Field(description="A path on the computer of this executor")
    branch: str | None
    head: CommitSha


class Worktrees(Message):
    worktrees: tuple[Worktree, ...]


class WorktreeState(Worktree):
    is_dirty: bool


class WorktreeStates(Message):
    worktrees: tuple[WorktreeState, ...]


class CloneOrder(Message):
    project: UUID
    worktree: str | None = Field(description="The path of a listed worktree, or the project itself")
    branch: str
    workspace: Place


class CommitCloneOrder(Message):
    project: UUID
    commit: CommitSha
    workspace: Place


class WorkspaceBranch(Message):
    project: UUID
    workspace: Place
    branch: str


class BranchFetch(WorkspaceBranch):
    checked: CommitSha | None


class BranchFetched(Message):
    changed: bool
    head: CommitSha


class BranchHead(Message):
    head: CommitSha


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
    project: UUID
    url: str
    branch: str
    commit: CommitSha


class PushAnswer(Message):
    pushed: bool


class ProjectCommit(Message):
    project: UUID
    commit: CommitSha


class Subjects(Message):
    subjects: tuple[str, ...]


class Repository(Message):
    owner: str
    name: str


class PullRequestNumber(Message):
    repository: Repository
    number: NonNegativeInt


class PullRequestSearch(Message):
    repository: Repository
    branch: str


class PullRequestOrder(Message):
    repository: Repository
    branch: str
    base: str
    title: str
    body: str


class PullRequestInfo(Message):
    number: NonNegativeInt
    url: str
    state: Literal["open", "closed", "merged"]


class PullRequestFound(Message):
    pull_request: PullRequestInfo | None


class CheckInfo(Message):
    name: str
    outcome: Literal["passed", "failed", "broken", "pending"]
    url: str | None
    may_be_required: bool


class PullRequestChecks(Message):
    state: Literal["open", "closed", "merged"]
    head: CommitSha
    has_conflict: bool | None
    checks: tuple[CheckInfo, ...]
    all_listed: bool
    required: tuple[str, ...]


class SessionId(Message):
    session: UUID


class ArtifactCopy(Message):
    source: UUID
    target: UUID


class FileRequest(Message):
    session: UUID
    path: str = Field(description="Inside the artifacts of the session")
    offset: NonNegativeInt
    size: int = Field(gt=0, le=MAX_FILE_PIECE_BYTES)


class FilePiece(Message):
    content: Content
    is_last: bool


class AttachmentPiece(Message):
    session: UUID
    name: str
    offset: NonNegativeInt
    content: Content


class AttachmentName(Message):
    session: UUID
    name: str


class CheckId(Message):
    check: UUID


@dataclass(frozen=True)
class Method[P: Message, R: Message]:
    name: str
    params: type[P]
    result: type[R]
    sends: str | None = None


ECHO = Method("executor.echo", Echo, LineCount, sends="The same lines, as often as asked")

METHODS: tuple[Method[Any, Any], ...] = (
    ECHO,
    Method("container.workspace_problem", WorkspaceQuestion, WorkspaceAnswer),
    Method("container.create", ContainerOrder, ContainerId),
    Method("container.start", ContainerId, Nothing),
    Method("container.stop", ContainerId, Nothing),
    Method("container.remove", ContainerId, Nothing),
    Method("container.discard", ContainerId, Nothing),
    Method("container.list", Nothing, ContainerStates),
    Method("container.inspect", ContainerId, ContainerState),
    Method("container.read_lines", LogRequest, LineCount, sends="The output of the container"),
    Method("container.release_network", ContainerId, NetworkReport),
    Method("container.load", Nothing, Load),
    Method("network.remove_abandoned", Nothing, Nothing),
    Method("limits.ask", LimitsQuestion, LineCount, sends="The output of the agent CLI"),
    Method("node.check", Nothing, Availability),
    Method("node.has_image", ImageName, ImageAnswer),
    Method("node.check_free_space", Nothing, FreeSpace),
    Method("project.set_folder", ProjectFolder, Nothing),
    Method("folder.look", FolderPath, FolderAnswer),
    Method("git.list_worktrees", ProjectId, Worktrees),
    Method("git.worktree_statuses", ProjectId, WorktreeStates),
    Method("git.create_clone", CloneOrder, Nothing),
    Method("git.clone_commit", CommitCloneOrder, Nothing),
    Method("git.fetch_branch", BranchFetch, BranchFetched),
    Method(
        "git.added_by_branch",
        WorkspaceBranch,
        BranchHead,
        sends="Two lines for each text: where it is, then the text",
    ),
    Method("git.remote_url", ProjectId, RemoteUrl),
    Method("git.manifest_names", ProjectId, FileNames),
    Method("git.push", BranchPushOrder, PushAnswer),
    Method("git.new_subjects", ProjectCommit, Subjects),
    Method("github.read_pull_request", PullRequestNumber, PullRequestChecks),
    Method("github.find_pull_request", PullRequestSearch, PullRequestFound),
    Method("github.open_pull_request", PullRequestOrder, PullRequestInfo),
    Method("github.close_pull_request", PullRequestNumber, PullRequestInfo),
    Method("workspace.look", WorkspaceId, WorkspaceFolder),
    Method("workspace.has_uncommitted_changes", WorkspaceId, ChangesAnswer),
    Method("workspace.remove", WorkspaceId, Nothing),
    Method("files.create_folders", SessionId, Nothing),
    Method("files.copy_artifacts", ArtifactCopy, Nothing),
    Method("files.read_artifact", FileRequest, FilePiece),
    Method("files.write_attachment", AttachmentPiece, Nothing),
    Method("files.remove_attachment", AttachmentName, Nothing),
    Method("files.delete_artifacts", SessionId, Nothing),
    Method("files.start_check", CheckId, Nothing),
    Method("files.create_check_artifacts", CheckId, Nothing),
    Method("files.delete_check", CheckId, Nothing),
)
