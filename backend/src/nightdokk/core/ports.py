from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path, PurePosixPath
from typing import Literal, Protocol
from uuid import UUID

from pydantic import ConfigDict

from nightdokk.core.connection import ConnectionLostEvent, ReconnectingEvent
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.models import (
    Artifact,
    ConfigSnapshot,
    DomainEvent,
    DomainEventKind,
    LimitWindow,
    NetworkBlockedPayload,
    Node,
    OrchestratorRun,
    Project,
    Session,
    StopKind,
    TokenUsage,
    WorktreeInfo,
    WorktreeStatus,
)
from nightdokk.core.run_query import RunQuery
from nightdokk.core.run_stages import RunFacts
from nightdokk.core.state_machine import SessionState


class ProjectNotFoundError(LookupError):
    def __init__(self, project_id: UUID) -> None:
        self.project_id = project_id
        super().__init__(f"Project not found: {project_id}")


class UnknownProviderError(ValueError):
    def __init__(self, provider: str) -> None:
        super().__init__(f"No provider is configured as {provider!r}")


class ProjectInUseError(ValueError):
    def __init__(self, project_id: UUID) -> None:
        self.project_id = project_id
        super().__init__(f"Project has dependent records: {project_id}")


class DuplicateProjectNameError(ValueError):
    def __init__(self, name: str) -> None:
        self.name = name
        super().__init__(f"Project with name '{name}' already exists")


class SnapshotNotFoundError(LookupError):
    def __init__(self, snapshot_id: UUID) -> None:
        self.snapshot_id = snapshot_id
        super().__init__(f"Config snapshot not found: {snapshot_id}")


class BackupFailedError(RuntimeError):
    pass


class BranchMovedError(RuntimeError):
    pass


class VcsError(RuntimeError):
    pass


class UpdateCommandError(RuntimeError):
    pass


class NodeRepositoryPort(Protocol):
    def list_nodes(self) -> list[Node]: ...

    def save_heartbeat(self, node_id: UUID, online: bool, at: datetime) -> None: ...


class ProjectRepositoryPort(Protocol):
    def create_project(self, project: Project) -> None: ...

    def get_project(self, project_id: UUID) -> Project: ...

    def list_projects(self) -> list[Project]: ...

    def delete_project(self, project_id: UUID) -> None: ...


class SnapshotRepositoryPort(Protocol):
    def save_or_get_snapshot(self, snapshot: ConfigSnapshot) -> ConfigSnapshot: ...

    def get_snapshot(self, snapshot_id: UUID) -> ConfigSnapshot: ...


class OrchestratorRepositoryPort(Protocol):
    def create_run(self, run: OrchestratorRun, tags: tuple[str, ...] = ()) -> None: ...

    def get_run(self, run_id: UUID) -> OrchestratorRun: ...

    def update_run(self, run: OrchestratorRun) -> None: ...

    def list_running_runs(self) -> list[OrchestratorRun]: ...

    def list_queued_runs(self) -> list[OrchestratorRun]: ...

    def step_sessions(self, run_id: UUID) -> list[Session]: ...

    def record_head(self, run_id: UUID, commit: str, *, handed_over: bool) -> None: ...

    def run_facts(self, run_id: UUID) -> RunFacts: ...


class RetentionRepositoryPort(Protocol):
    def prune_events_before(self, cutoff: datetime) -> None: ...

    def expired_sessions(self, cutoff: datetime) -> list[Session]: ...

    def is_last_in_expired_workspace(self, session_id: UUID, cutoff: datetime) -> bool: ...

    def compact(self) -> None: ...

    def backup_to(self, dest_path: Path) -> None: ...

    def auto_backup(self) -> bool: ...

    def set_auto_backup(self, enabled: bool) -> None: ...

    def backup_state(self) -> tuple[bool, str | None]: ...

    def set_backup_failure(self, failure: str | None) -> None: ...


@dataclass(frozen=True)
class FetchedBranch:
    changed: bool
    head: str


@dataclass(frozen=True)
class AddedText:
    where: str
    text: str


@dataclass(frozen=True)
class BranchAdditions:
    head: str
    texts: tuple[AddedText, ...]


@dataclass(frozen=True)
class RunningCode:
    commit: str
    changed: bool


@dataclass(frozen=True)
class PageVersion:
    commit: str
    folder: Path


type PageVersionReader = Callable[[], PageVersion | None]


@dataclass(frozen=True)
class CommitTitle:
    commit: str
    title: str


@dataclass(frozen=True)
class MainComparison:
    ahead: int
    behind: int
    missing: tuple[CommitTitle, ...]
    changed_files: tuple[str, ...]


class VcsPort(Protocol):
    def list_worktrees(
        self, repo_path: Path, worktrees_root: Path | None
    ) -> list[WorktreeInfo]: ...

    def worktree_statuses(
        self, repo_path: Path, worktrees_root: Path | None
    ) -> list[WorktreeStatus]: ...

    def create_isolated_clone(
        self, source_path: Path, branch_name: str, target_dir: Path
    ) -> None: ...

    def fetch_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str, checked: str | None = None
    ) -> FetchedBranch: ...

    def added_by_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str
    ) -> BranchAdditions: ...

    def has_uncommitted_changes(self, clone: Path) -> bool: ...

    def clone_commit(self, source_path: Path, commit: str, target_dir: Path) -> None: ...

    def remove_workspace(self, workspace_dir: Path) -> None: ...

    def remote_url(self, repo_path: Path) -> str | None: ...


class ClockPort(Protocol):
    def now(self) -> datetime: ...


class SessionRepositoryPort(Protocol):
    def stream_transaction(self) -> AbstractContextManager[None]: ...

    def create_session(self, session: Session, tags: tuple[str, ...] = ()) -> None: ...

    def get_session(self, session_id: UUID) -> Session: ...

    def update_session(self, session: Session) -> None: ...

    def list_sessions(
        self,
        *,
        project_id: UUID | None = None,
        state: SessionState | None = None,
        tag: str | None = None,
    ) -> list[Session]: ...

    def list_resumable_sessions(self) -> list[Session]: ...

    def list_running_sessions(self) -> list[Session]: ...

    def list_unfetched_sessions(self) -> list[Session]: ...

    def has_working_session(self) -> bool: ...


class EventRepositoryPort(Protocol):
    def append_event(
        self, session_id: UUID, kind: DomainEventKind, payload_json: str, created_at: datetime
    ) -> DomainEvent: ...

    def claim_network_report(self, session_id: UUID, container_id: str) -> bool: ...

    def count_events(self, session_id: UUID) -> int: ...

    def list_events(
        self, session_id: UUID, *, after_id: int = 0, kind: DomainEventKind | None = None
    ) -> list[DomainEvent]: ...


@dataclass(frozen=True)
class TokenCounts:
    __pydantic_config__ = ConfigDict(json_schema_serialization_defaults_required=True)

    input_tokens: int
    output_tokens: int
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0


@dataclass(frozen=True)
class UsageRecord:
    session_id: UUID
    provider: str
    account_id: str
    model: str | None
    counts: TokenCounts
    recorded_at: datetime
    total_key: tuple[str, str] = ("", "")


class TokenUsageRepositoryPort(Protocol):
    def record_usage(self, record: UsageRecord) -> TokenUsage | None: ...

    def usage_by_model(self, session_id: UUID) -> dict[str | None, TokenCounts]: ...


@dataclass(frozen=True)
class RunRecords:
    sessions: Sequence[Session]
    workflows: Sequence[OrchestratorRun]
    usage: Mapping[UUID, TokenCounts]
    models: Mapping[UUID, tuple[str, ...]]
    tags: Mapping[UUID, tuple[str, ...]]
    facts: Mapping[UUID, RunFacts]
    questions: Mapping[UUID, str]


class RunRepositoryPort(Protocol):
    def list_run_records(self, query: RunQuery) -> RunRecords: ...

    def get_run_records(self, run_id: UUID) -> RunRecords: ...


class LimitRepositoryPort(Protocol):
    def upsert_limit(self, window: LimitWindow) -> None: ...

    def list_limits(self) -> list[LimitWindow]: ...


class ArtifactRepositoryPort(Protocol):
    def add_artifact(self, artifact: Artifact) -> None: ...

    def list_artifacts(self, session_id: UUID) -> list[Artifact]: ...


@dataclass(frozen=True)
class ReadOnlyFile:
    path: PurePosixPath
    content: str


@dataclass(frozen=True)
class EmptyFolder:
    path: PurePosixPath


type LockedPath = ReadOnlyFile | EmptyFolder


@dataclass(frozen=True)
class ContainerSpec:
    session_id: UUID
    node_id: UUID
    image: str
    workspace: Path
    artifacts: Path
    command: tuple[str, ...]
    provider: str | None
    egress: EgressPolicy
    needs_graphics: bool = False
    locked: tuple[LockedPath, ...] = ()
    may_start: Callable[[], bool] = field(default=lambda: True, compare=False)


@dataclass(frozen=True)
class ContainerInfo:
    id: str
    session_id: UUID
    node_id: UUID
    running: bool
    exit_code: int | None
    network_open: bool = False
    started: bool = True


class NodeTimeoutError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("Podman did not finish in time")


class NodeUnavailableError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("Podman is not responding")


class ContainerNotStoppedError(RuntimeError):
    def __init__(self, reason: Exception) -> None:
        super().__init__(f"The container did not stop: {reason}")


class ExecutionNodePort(Protocol):
    def start_container(self, spec: ContainerSpec) -> str: ...

    def stop_container(self, container_id: str) -> None: ...

    def remove_container(self, container_id: str) -> None: ...

    def discard_container(self, container_id: str) -> None: ...

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None: ...

    def remove_abandoned_networks(self) -> None: ...

    def inspect_container(self, container_id: str) -> ContainerInfo: ...

    def list_managed_containers(self) -> list[ContainerInfo]: ...

    def is_available(self) -> bool: ...

    def has_image(self, image: str) -> bool | None: ...

    def stream_logs(self, container_id: str) -> Iterator[str]: ...

    def read_ended_log(self, container_id: str, max_bytes: int) -> Iterator[str]: ...

    def check_disk_space_bytes(self, path: Path) -> int: ...


@dataclass(frozen=True)
class SessionIdEvent:
    session_id: str
    kind: Literal["session_id"] = "session_id"


@dataclass(frozen=True)
class ToolCallEvent:
    name: str
    running: bool = False
    kind: Literal["tool_call"] = "tool_call"


@dataclass(frozen=True)
class ToolResultEvent:
    count: int
    kind: Literal["tool_result"] = "tool_result"


@dataclass(frozen=True)
class StopEvent:
    stop: StopKind
    message: str
    kind: Literal["stop"] = "stop"


@dataclass(frozen=True)
class TokenUsageEvent:
    model: str | None
    counts: TokenCounts
    total_of: str = ""
    kind: Literal["token_usage"] = "token_usage"


@dataclass(frozen=True)
class WaitingInputEvent:
    prompt: str
    kind: Literal["waiting_input"] = "waiting_input"


@dataclass(frozen=True)
class RateLimitEvent:
    resets_at: datetime | None
    kind: Literal["rate_limit"] = "rate_limit"


@dataclass(frozen=True)
class RetryEvent:
    reason: Literal["transient", "turn_limit"]
    message: str
    kind: Literal["retry"] = "retry"


@dataclass(frozen=True)
class CompletedEvent:
    kind: Literal["completed"] = "completed"


@dataclass(frozen=True)
class ErrorEvent:
    message: str
    kind: Literal["error"] = "error"


@dataclass(frozen=True)
class WarningEvent:
    shape: str
    kind: Literal["warning"] = "warning"


type ProviderEvent = (
    SessionIdEvent
    | ToolCallEvent
    | ToolResultEvent
    | StopEvent
    | TokenUsageEvent
    | WaitingInputEvent
    | RateLimitEvent
    | RetryEvent
    | ConnectionLostEvent
    | ReconnectingEvent
    | CompletedEvent
    | ErrorEvent
    | WarningEvent
)


class ProviderPort(Protocol):
    api_hosts: frozenset[str]
    ai_host: str

    def build_command(
        self, prompt: str, resume_session_id: str | None, mode: str
    ) -> tuple[str, ...]: ...

    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]: ...

    def fetch_quota(self) -> list[LimitWindow]: ...

    def locked_paths(self) -> tuple[LockedPath, ...]: ...

    def workspace_problem(self, workspace: Path) -> str | None: ...
