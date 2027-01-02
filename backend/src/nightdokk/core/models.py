import hashlib
from enum import StrEnum
from pathlib import Path, PurePosixPath
from typing import Annotated, ClassVar, Literal, Self
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator

from nightdokk.core.state_machine import TERMINAL_STATES, SessionState, transition

NodeCapability = Literal["cpu", "xvfb", "gpu"]
NodeStatus = Literal["online", "offline", "degraded"]
SnapshotKind = Literal["session", "orchestrator"]
DomainEventKind = Literal[
    "state_changed",
    "tool_call",
    "input_requested",
    "user_reply",
    "warning",
    "network_blocked",
]
LimitWindowKind = Literal["5h", "7d"]
LimitSource = Literal["provider_telemetry", "rate_limit_signal"]
ArtifactDirection = Literal["agent_output", "user_input"]


class DomainModel(BaseModel):
    model_config = ConfigDict(
        frozen=True, strict=True, extra="forbid", json_schema_serialization_defaults_required=True
    )

    def validated_copy(self, **changes: object) -> Self:
        return type(self).model_validate({**dict(self), **changes})


class LocalTransport(DomainModel):
    kind: Literal["local"] = "local"


class RemoteAgentTransport(DomainModel):
    kind: Literal["remote_agent"] = "remote_agent"
    endpoint: str = Field(min_length=1, pattern=r"^https?://")


NodeTransport = Annotated[LocalTransport | RemoteAgentTransport, Field(discriminator="kind")]


class Node(DomainModel):
    id: UUID
    name: str = Field(min_length=1)
    transport: NodeTransport
    capabilities: frozenset[NodeCapability]
    status: NodeStatus
    last_heartbeat_at: AwareDatetime | None = None
    created_at: AwareDatetime

    @field_validator("capabilities")
    @classmethod
    def _must_include_cpu(cls, value: frozenset[NodeCapability]) -> frozenset[NodeCapability]:
        if "cpu" not in value:
            raise ValueError("Node capabilities must always include 'cpu'")
        return value


class ProjectTheme(DomainModel):
    accent_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    background_style: Literal["solid", "tint", "gradient"] | None = None
    badge_icon: str | None = Field(default=None, min_length=1, max_length=64)


class Project(DomainModel):
    id: UUID
    name: str = Field(min_length=1, max_length=100)
    repo_path: Path
    worktrees_root: Path | None = None
    default_branch: str = Field(default="main", min_length=1)
    theme: ProjectTheme = ProjectTheme()
    created_at: AwareDatetime

    @field_validator("repo_path")
    @classmethod
    def _repo_path_must_be_absolute(cls, value: Path) -> Path:
        if not value.is_absolute():
            raise ValueError("repo_path must be an absolute path")
        return value

    @field_validator("worktrees_root")
    @classmethod
    def _worktrees_root_must_be_absolute(cls, value: Path | None) -> Path | None:
        if value is not None and not value.is_absolute():
            raise ValueError("worktrees_root must be an absolute path")
        return value


class ConfigSnapshot(DomainModel):
    id: UUID
    kind: SnapshotKind
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    payload_json: str
    created_at: AwareDatetime

    @model_validator(mode="after")
    def _verify_sha256(self) -> "ConfigSnapshot":
        expected = hashlib.sha256(self.payload_json.encode("utf-8")).hexdigest()
        if self.sha256 != expected:
            raise ValueError("sha256 does not match payload_json digest")
        return self


class PausedLimitInfo(DomainModel):
    resume_at: AwareDatetime


CommitSha = Annotated[str, Field(pattern=r"^[0-9a-f]{40}$")]


class BranchFetchDone(DomainModel):
    kind: Literal["fetched", "up_to_date", "no_workspace"]
    at: AwareDatetime
    head: CommitSha | None = None


class BranchFetchFailed(DomainModel):
    kind: Literal["failed"] = "failed"
    at: AwareDatetime
    error: str


class BranchFetchRefused(DomainModel):
    kind: Literal["forbidden_mention"] = "forbidden_mention"
    at: AwareDatetime
    report: str


BranchFetch = Annotated[
    BranchFetchDone | BranchFetchFailed | BranchFetchRefused, Field(discriminator="kind")
]


class OrchestratorRunState(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    WAITING_INPUT = "waiting_input"
    PAUSED_LIMIT = "paused_limit"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class SessionFailedReason(DomainModel):
    kind: Literal["session_failed"] = "session_failed"
    error: str | None


class UsageLimitReason(DomainModel):
    kind: Literal["usage_limit"] = "usage_limit"
    resume_at: AwareDatetime


class StepFailedReason(DomainModel):
    kind: Literal["step_failed"] = "step_failed"
    step_id: str = Field(min_length=1)


class NodeUnavailableReason(DomainModel):
    kind: Literal["node_unavailable"] = "node_unavailable"


class NoConnectionReason(DomainModel):
    kind: Literal["no_connection"] = "no_connection"


class RetryingReason(DomainModel):
    kind: Literal["retrying"] = "retrying"
    resume_at: AwareDatetime
    error: str


class CancellingReason(DomainModel):
    kind: Literal["cancelling"] = "cancelling"


class LaunchFailedReason(DomainModel):
    kind: Literal["launch_failed"] = "launch_failed"
    step_id: str = Field(min_length=1)
    error: str


class BranchFetchFailedReason(DomainModel):
    kind: Literal["branch_fetch_failed"] = "branch_fetch_failed"
    step_id: str = Field(min_length=1)
    error: str


class RetriesExhaustedReason(DomainModel):
    kind: Literal["retries_exhausted"] = "retries_exhausted"
    step_id: str = Field(min_length=1)


class ProfileUnreadableReason(DomainModel):
    kind: Literal["profile_unreadable"] = "profile_unreadable"
    error: str


RoundsCause = Literal["checks", "forbidden_mention", "conflict", "comments"]


class RoundsExhaustedReason(DomainModel):
    kind: Literal["rounds_exhausted"] = "rounds_exhausted"
    step_id: str = Field(min_length=1)
    rounds: int = Field(ge=1)
    cause: RoundsCause = "checks"


WorkflowFailure = Annotated[
    LaunchFailedReason
    | StepFailedReason
    | BranchFetchFailedReason
    | RetriesExhaustedReason
    | RoundsExhaustedReason
    | ProfileUnreadableReason,
    Field(discriminator="kind"),
]


class OrchestratorRun(DomainModel):
    id: UUID
    project_id: UUID
    node_id: UUID
    snapshot_id: UUID
    name: str
    current_step_id: str | None
    state: OrchestratorRunState
    failure: WorkflowFailure | None = None
    source_ref: str | None = None
    created_at: AwareDatetime
    updated_at: AwareDatetime

    @model_validator(mode="after")
    def _failure_only_after_it_failed(self) -> "OrchestratorRun":
        may_have_failed = (OrchestratorRunState.FAILED, OrchestratorRunState.CANCELLED)
        if self.failure is not None and self.state not in may_have_failed:
            raise ValueError("failure must only be set when the run failed")
        return self


class OrchestratorLink(DomainModel):
    run_id: UUID
    step_id: str = Field(min_length=1)


class StopKind(StrEnum):
    SIGN_IN = "sign_in"
    TIME_LIMIT = "time_limit"
    COST_LIMIT = "cost_limit"
    STALLED = "stalled"


class ResumeProblem(DomainModel):
    kind: Literal["node_unavailable", "no_connection", "signed_out", "overloaded", "retrying"]
    error: str


class Recovery(DomainModel):
    retries: int = Field(default=0, ge=0)
    continued: bool = False
    limit_reset: AwareDatetime | None = None
    next_limit_try: AwareDatetime | None = None
    overloads: int = Field(default=0, ge=0)
    failed_resumes: int = Field(default=0, ge=0)
    outside_stops: int = Field(default=0, ge=0)
    lost_connections: int = Field(default=0, ge=0)
    conversation_lost: bool = False
    problem: ResumeProblem | None = None


class SessionStop(DomainModel):
    number: int = Field(ge=1)
    kind: StopKind
    acknowledged: bool = False


class Session(DomainModel):
    id: UUID
    node_id: UUID
    project_id: UUID
    snapshot_id: UUID
    orchestrator: OrchestratorLink | None = None
    title: str = Field(min_length=1)
    provider: str = Field(min_length=1)
    agent: str = Field(min_length=1)
    mode: str = Field(min_length=1)
    state: SessionState
    cancelling: bool = False
    archiving: bool = False
    ending: bool = False
    archived_at: AwareDatetime | None = None
    paused_limit: PausedLimitInfo | None = None
    question_id: int | None = Field(default=None, ge=1)
    provider_session_id: str | None = None
    container_id: str | None = None
    needs_graphics: bool = False
    pinned: bool = False
    stream_line_offset: int = Field(default=0, ge=0)
    source_ref: str = Field(min_length=1)
    branch_name: str = Field(min_length=1)
    branch_fetch: BranchFetch | None = None
    stop: SessionStop | None = None
    stop_count: int = Field(default=0, ge=0)
    recovery: Recovery = Field(default_factory=Recovery)
    last_activity_at: AwareDatetime | None = None
    open_tool_calls: int = Field(default=0, ge=0)
    pr_url: str | None = None
    error_message: str | None = None
    started_at: AwareDatetime | None = None
    finished_at: AwareDatetime | None = None
    created_at: AwareDatetime
    updated_at: AwareDatetime

    @property
    def is_closing(self) -> bool:
        return self.cancelling or self.archiving

    @property
    def is_finishing(self) -> bool:
        return self.is_closing or self.ending

    def validated_copy(self, **changes: object) -> Self:
        state = changes.get("state", self.state)
        if isinstance(state, SessionState) and state != self.state:
            transition(self.state, state, of_run=self.orchestrator is not None)
        return super().validated_copy(**changes)

    @model_validator(mode="after")
    def _validate_session_invariants(self) -> "Session":
        is_paused_limit = self.state == SessionState.PAUSED_LIMIT
        if (self.paused_limit is not None) != is_paused_limit:
            raise ValueError("paused_limit must be set if and only if state is 'paused_limit'")
        if self.question_id is not None and self.state != SessionState.WAITING_INPUT:
            raise ValueError("question_id must only be set when state is 'waiting_input'")
        over = self.state in TERMINAL_STATES or self.archived_at is not None
        if self.branch_fetch is not None and not over:
            raise ValueError("branch_fetch must only be set when the session is over")
        if self.stop is not None and self.state != SessionState.FAILED:
            raise ValueError("stop must only be set when the session failed")
        if self.stop is not None and self.stop.number != self.stop_count:
            raise ValueError("stop must be the latest stop")
        owners = [self.id]
        if self.orchestrator is not None:
            owners.insert(0, self.orchestrator.run_id)
        allowed = [f"nightdokk/{owner}" for owner in owners]
        if self.branch_name not in allowed:
            raise ValueError(f"branch_name must be '{allowed[0]}'")
        return self

    @property
    def workspace_id(self) -> UUID:
        return UUID(self.branch_name.removeprefix("nightdokk/"))


class StateChangedPayload(DomainModel):
    kind: ClassVar[DomainEventKind] = "state_changed"
    state: SessionState


class ToolCallPayload(DomainModel):
    kind: ClassVar[DomainEventKind] = "tool_call"
    name: str


class InputRequestedPayload(DomainModel):
    kind: ClassVar[DomainEventKind] = "input_requested"
    prompt: str


class UserReplyPayload(DomainModel):
    kind: ClassVar[DomainEventKind] = "user_reply"
    text: str
    files: tuple[str, ...]


class WarningPayload(DomainModel):
    kind: ClassVar[DomainEventKind] = "warning"
    shape: str
    provider: str
    stream_offset: int = Field(ge=0)


class BlockedHost(DomainModel):
    host: str = Field(min_length=1, max_length=253)
    count: int = Field(ge=1)


class NetworkBlockedPayload(DomainModel):
    kind: ClassVar[DomainEventKind] = "network_blocked"
    hosts: tuple[BlockedHost, ...] = Field(min_length=1, max_length=20)
    more_hosts: int = Field(ge=0)


EventPayload = (
    StateChangedPayload
    | ToolCallPayload
    | InputRequestedPayload
    | UserReplyPayload
    | WarningPayload
    | NetworkBlockedPayload
)


class TruncatedPayload(DomainModel):
    truncated: Literal[True] = True


class DomainEvent(DomainModel):
    id: int = Field(ge=1)
    session_id: UUID
    kind: DomainEventKind
    payload_json: str
    created_at: AwareDatetime

    @field_validator("payload_json")
    @classmethod
    def _payload_within_8kb(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 8192:
            raise ValueError("payload_json must not exceed 8192 UTF-8 bytes")
        return value


class TokenUsage(DomainModel):
    id: int = Field(ge=1)
    session_id: UUID
    provider: str = Field(min_length=1)
    account_id: str = Field(min_length=1)
    model: Annotated[str, Field(min_length=1)] | None = None
    input_tokens: int = Field(ge=0)
    output_tokens: int = Field(ge=0)
    cache_read_tokens: int = Field(ge=0)
    cache_write_tokens: int = Field(ge=0)
    recorded_at: AwareDatetime


class LimitWindow(DomainModel):
    provider: str = Field(min_length=1)
    account_id: str = Field(min_length=1)
    window_kind: LimitWindowKind
    remaining_pct: float | None = Field(default=None, ge=0.0, le=100.0, allow_inf_nan=False)
    resets_at: AwareDatetime | None = None
    source: LimitSource
    updated_at: AwareDatetime

    @model_validator(mode="after")
    def _rate_limit_signal_requires_zero_pct(self) -> "LimitWindow":
        if self.source == "rate_limit_signal" and self.remaining_pct != 0.0:
            raise ValueError("rate_limit_signal must report remaining_pct == 0.0")
        return self


class Artifact(DomainModel):
    id: UUID
    session_id: UUID
    direction: ArtifactDirection
    relative_path: str
    mime_type: str = Field(min_length=1)
    size_bytes: int = Field(ge=0)
    created_at: AwareDatetime

    @field_validator("relative_path")
    @classmethod
    def _validate_relative_path(cls, value: str) -> str:
        if not value:
            raise ValueError("relative_path must not be empty")
        posix_path = PurePosixPath(value)
        if posix_path.is_absolute() or ".." in posix_path.parts:
            raise ValueError("relative_path must be relative and must not contain '..'")
        return value


class WorktreeInfo(DomainModel):
    path: Path
    branch: str | None = None
    head_sha: CommitSha

    @field_validator("path")
    @classmethod
    def _path_must_be_absolute(cls, value: Path) -> Path:
        if not value.is_absolute():
            raise ValueError("WorktreeInfo.path must be an absolute path")
        return value


class WorktreeStatus(WorktreeInfo):
    is_dirty: bool


class DiskFullError(OSError):
    pass
