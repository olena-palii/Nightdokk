from dataclasses import dataclass
from typing import Any, Literal

from pydantic import Field

from nightdokk.executor.code_messages import (
    CodeCommit,
    CodeFolder,
    CodeRemote,
    CodeVersion,
    FilesAnswer,
    FilesQuestion,
    MainAnswer,
    MainQuestion,
)
from nightdokk.executor.fields import (
    Content,
    Count,
    ExitCode,
    Id,
    Message,
    PieceSize,
    Version,
)
from nightdokk.executor.git_messages import (
    AddedText,
    BaseAnswer,
    BaseOrder,
    BranchFetch,
    BranchFetched,
    BranchHead,
    BranchPushOrder,
    ChangesAnswer,
    CloneOrder,
    CommitCloneOrder,
    CopyOrder,
    FileNames,
    FolderAnswer,
    FolderPath,
    FoundSecrets,
    Place,
    ProjectCommit,
    ProjectFolder,
    ProjectId,
    ProjectQuestion,
    PushAnswer,
    RemoteUrl,
    SecretReport,
    SecretSearch,
    Subjects,
    TextSearch,
    WorkAnswer,
    WorkQuestion,
    WorkspaceBranch,
    WorkspaceFolder,
    WorkspaceId,
    Worktrees,
    WorktreeStates,
)
from nightdokk.executor.github_messages import (
    AnswerOrder,
    CheckLogRequest,
    Conversation,
    MergeAnswer,
    MergeOrder,
    PullRequestChecks,
    PullRequestFound,
    PullRequestInfo,
    PullRequestNumber,
    PullRequestOrder,
    PullRequestSearch,
    RerunAnswer,
    RerunOrder,
    ThreadOrder,
)

MAX_LINE_BYTES = 8 * 1024 * 1024

type RemoteProblem = Literal[
    "unreachable",
    "signed_out",
    "no_right",
    "refused",
    "branch_moved",
    "no_github",
    "local_git",
    "elsewhere",
]

type ErrorKind = Literal[
    "node_timeout",
    "node_unavailable",
    "no_such_container",
    "no_such_artifact",
    "branch_moved",
    "vcs",
    "remote",
    "disk_full",
    "invalid_request",
    "not_supported",
    "not_ready",
    "failed",
]


class Hello(Message):
    protocol: Version = Field(description="Goes up with every change of a message")
    node: Id


class HelloMessage(Message):
    hello: Hello


class RequestMessage(Message):
    id: Count
    method: str
    params: dict[str, object]


class CancelMessage(Message):
    cancel: Count = Field(description="The id of a request. Its answer still comes")


class PauseMessage(Message):
    pause: Count = Field(description="The id of a request that sends no more lines for now")


class ResumeMessage(Message):
    resume: Count = Field(description="The id of a paused request that goes on")


class ResultMessage(Message):
    id: Count
    result: dict[str, object]


class LinePiece(Message):
    index: Count
    text: str
    is_last: bool = Field(description="False while more pieces of the same line follow")


class LineMessage(Message):
    id: Count
    line: LinePiece


class Failure(Message):
    kind: ErrorKind
    message: str
    problem: RemoteProblem | None = Field(description="Only for the kind remote")


class FailureMessage(Message):
    id: Count
    error: Failure


type ToExecutor = RequestMessage | CancelMessage | PauseMessage | ResumeMessage
type FromExecutor = HelloMessage | LineMessage | ResultMessage | FailureMessage


class Nothing(Message):
    pass


class LineCount(Message):
    lines: Count


class Echo(Message):
    lines: tuple[str, ...]
    repeat: Count


class ContainerId(Message):
    container: str


class ContainerOrder(Message):
    attempt: Id = Field(description="New for each start, the same when a create is repeated")
    owner: Place = Field(description="Its artifacts are mounted")
    workspace: Place = Field(description="The session whose clone is mounted, or the check")
    image: str
    command: tuple[str, ...]
    provider: str | None
    hosts: tuple[str, ...]
    needs_graphics: bool


class ContainerState(Message):
    id: str
    attempt: Id | None
    session: Id
    running: bool
    started: bool
    network_open: bool
    exit_code: ExitCode | None


class ContainerStates(Message):
    containers: tuple[ContainerState, ...]


class RefusedHost(Message):
    host: str
    count: Count


class RefusedHosts(Message):
    hosts: tuple[RefusedHost, ...]
    more_hosts: Count


class NetworkReport(Message):
    blocked: RefusedHosts | None


class LogRequest(Message):
    container: str
    after: Count = Field(description="Lines to leave out at the start")
    follow: bool
    max_bytes: Count | None


class Ceiling(Message):
    cpus: Count
    memory_bytes: Count


class LoadReading(Message):
    container: str
    session: Id
    cpu_micros: Count
    taken_micros: Count
    memory_bytes: Count


class Load(Message):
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


class ImageWithLabel(Message):
    image: str
    label: str


class ImageAge(Message):
    old: bool


class ProviderName(Message):
    provider: str


class SignInMark(Message):
    mark: str | None = Field(
        description="Without spaces around it, null when there is no file. A file that cannot be "
        "read is an error"
    )


class FreeSpace(Message):
    free_bytes: Count


class SessionId(Message):
    session: Id


class ArtifactCopy(Message):
    source: Id
    target: Id


class FileRequest(Message):
    session: Id
    path: str = Field(description="Inside the artifacts of the session")
    offset: Count
    size: PieceSize


class FilePiece(Message):
    version: str = Field(description="Another one when the file was changed or replaced")
    content: Content
    is_last: bool


class AttachmentPiece(Message):
    session: Id
    name: str
    offset: Count
    content: Content
    is_last: bool = Field(description="The file gets its name only after the last piece")


class AttachmentName(Message):
    session: Id
    name: str


class CheckId(Message):
    check: Id


@dataclass(frozen=True)
class Method[P: Message, R: Message]:
    name: str
    params: type[P]
    result: type[R]
    sends: str | None = None
    line: type[Message] | None = None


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
    Method("container.ceiling", Nothing, Ceiling),
    Method("container.load", Nothing, Load),
    Method("network.remove_abandoned", Nothing, Nothing),
    Method("limits.ask", LimitsQuestion, LineCount, sends="The output of the agent CLI"),
    Method("node.check", Nothing, Availability),
    Method("node.has_image", ImageName, ImageAnswer),
    Method("node.image_is_old", ImageWithLabel, ImageAge),
    Method("node.check_free_space", Nothing, FreeSpace),
    Method("node.read_sign_in_mark", ProviderName, SignInMark),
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
        sends="One added text in each line, as JSON",
        line=AddedText,
    ),
    Method("secrets.check", Nothing, Availability),
    Method("secrets.find_in_branch", SecretSearch, SecretReport),
    Method("secrets.find_in_texts", TextSearch, FoundSecrets),
    Method("git.remote_url", ProjectQuestion, RemoteUrl),
    Method("git.manifest_names", ProjectQuestion, FileNames),
    Method("git.push", BranchPushOrder, PushAnswer),
    Method("git.new_subjects", ProjectCommit, Subjects),
    Method("git.has_work", WorkQuestion, WorkAnswer),
    Method("git.refresh_copy", CopyOrder, Nothing),
    Method("git.write_newest_base", BaseOrder, BaseAnswer),
    Method("github.read_pull_request", PullRequestNumber, PullRequestChecks),
    Method("github.find_pull_request", PullRequestSearch, PullRequestFound),
    Method("github.open_pull_request", PullRequestOrder, PullRequestInfo),
    Method("github.close_pull_request", PullRequestNumber, PullRequestInfo),
    Method("github.reopen_pull_request", PullRequestNumber, PullRequestInfo),
    Method("github.merge_pull_request", MergeOrder, MergeAnswer),
    Method("github.rerun_checks", RerunOrder, RerunAnswer),
    Method("github.read_check_log", CheckLogRequest, LineCount, sends="The log of the check"),
    Method(
        "github.read_comments",
        PullRequestNumber,
        LineCount,
        sends="One conversation in each line, as JSON",
        line=Conversation,
    ),
    Method("github.answer_comment", AnswerOrder, Nothing),
    Method("github.set_resolved", ThreadOrder, Nothing),
    Method("code.commit", CodeFolder, CodeCommit),
    Method("code.read_version", CodeFolder, CodeVersion),
    Method("code.has_remote", CodeFolder, CodeRemote),
    Method("code.fetch_main", CodeFolder, CodeCommit),
    Method("code.compare_with_main", MainQuestion, MainAnswer),
    Method("code.has_files", FilesQuestion, FilesAnswer),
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
