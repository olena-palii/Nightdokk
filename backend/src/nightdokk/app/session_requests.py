import hashlib
import logging
import os
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

from nightdokk.app.node_gate import NodeGate
from nightdokk.app.node_watch import require_node
from nightdokk.app.sessions import SessionService
from nightdokk.app.stream_files import ReplyFile
from nightdokk.app.workspaces import UnknownSourceRefError
from nightdokk.core.models import Artifact, ConfigSnapshot, DomainModel, Session
from nightdokk.core.ports import (
    ProjectRepositoryPort,
    SnapshotRepositoryPort,
    UnknownProviderError,
    VcsError,
)
from nightdokk.core.state_machine import WORKING_STATES, SessionState

_logger = logging.getLogger(__name__)


class CreateSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: UUID
    node_id: UUID | None = None
    title: str = Field(min_length=1)
    provider: Literal["claude", "codex", "antigravity"]
    agent: str = Field(min_length=1)
    mode: Literal["autonomous"] = "autonomous"
    prompt: str = Field(min_length=1)
    tags: tuple[str, ...] = ()
    needs_graphics: bool = False
    source_ref: str | None = Field(default=None, min_length=1)


class ArchivePreview(DomainModel):
    stops_agent: bool
    uncommitted_changes: bool | None


class SessionFiles(DomainModel):
    path: str | None


class ArtifactUnavailableError(LookupError):
    pass


class NodeMismatchError(ValueError):
    def __init__(self) -> None:
        super().__init__("node_id must match the configured local execution node")


REQUEST_ERRORS = (NodeMismatchError, UnknownProviderError, UnknownSourceRefError)


@dataclass(frozen=True)
class ArtifactFile:
    artifact: Artifact
    content: BinaryIO


@dataclass(frozen=True)
class RequestRepositories:
    projects: ProjectRepositoryPort
    snapshots: SnapshotRepositoryPort


def _open_artifact(directory: Path, relative_path: str) -> BinaryIO:
    parts = Path(relative_path).parts
    parent = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for part in parts[:-1]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
            os.close(parent)
            parent = child
        fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise OSError("Artifact content must be a regular file")
            return os.fdopen(fd, "rb")
        except BaseException:
            os.close(fd)
            raise
    finally:
        os.close(parent)


class SessionRequests:
    def __init__(
        self,
        service: SessionService,
        repositories: RequestRepositories,
        node_id: UUID,
        gate: NodeGate,
    ) -> None:
        self._service = service
        self._gate = gate
        self._projects = repositories.projects
        self._snapshots = repositories.snapshots
        self._node_id = node_id

    def create(self, request: CreateSessionRequest) -> Session:
        require_node(self._service.host.execution)
        if request.node_id is not None and request.node_id != self._node_id:
            raise NodeMismatchError
        project = self._projects.get_project(request.project_id)
        payload = request.model_dump_json()
        now = self._service.host.clock.now()
        snapshot = self._snapshots.save_or_get_snapshot(
            ConfigSnapshot(
                id=uuid4(),
                kind="session",
                sha256=hashlib.sha256(payload.encode()).hexdigest(),
                payload_json=payload,
                created_at=now,
            )
        )
        identifier = uuid4()
        session = Session(
            id=identifier,
            node_id=self._node_id,
            project_id=project.id,
            snapshot_id=snapshot.id,
            title=request.title,
            provider=request.provider,
            agent=request.agent,
            mode=request.mode,
            source_ref=request.source_ref or project.default_branch,
            needs_graphics=request.needs_graphics,
            branch_name=f"nightdokk/{identifier}",
            state=SessionState.QUEUED,
            created_at=now,
            updated_at=now,
        )
        return self._service.start(session, request.prompt, tags=request.tags)

    def reply(
        self, session_id: UUID, question: int, text: str, files: tuple[ReplyFile, ...]
    ) -> Session:
        require_node(self._service.host.execution)
        return self._service.reply(session_id, question, text, files)

    def cancel(self, session_id: UUID) -> Session:
        return self._service.cancel(session_id)

    def archive(self, session_id: UUID) -> Session:
        return self._service.archive(session_id)

    def preview_archive(self, session_id: UUID) -> ArchivePreview:
        session = self._service.get_session(session_id)
        return ArchivePreview(
            stops_agent=session.state in WORKING_STATES,
            uncommitted_changes=self._has_uncommitted_changes(session),
        )

    def files(self, session_id: UUID) -> SessionFiles:
        host = self._service.host
        workspace = host.storage.workspace(self._service.get_session(session_id))
        return SessionFiles(path=str(workspace) if host.vcs.is_folder(workspace) else None)

    def _has_uncommitted_changes(self, session: Session) -> bool | None:
        host = self._service.host
        workspace = host.storage.workspace(session)
        if not host.vcs.has_workspace(workspace):
            return False
        try:
            return host.vcs.has_uncommitted_changes(workspace)
        except (VcsError, OSError):
            _logger.exception("The changes of session %s cannot be read", session.id)
            return None

    def acknowledge_stop(self, session_id: UUID, number: int) -> Session:
        self._gate.require_recovered()
        return self._service.acknowledge_stop(session_id, number)

    def open_artifact(self, session_id: UUID, artifact_id: UUID) -> ArtifactFile:
        artifacts = self._service.list_artifacts(session_id)
        artifact = next((entry for entry in artifacts if entry.id == artifact_id), None)
        if artifact is None:
            raise ArtifactUnavailableError("Artifact not found")
        directory = self._service.artifact_directory(session_id)
        try:
            content = _open_artifact(directory, artifact.relative_path)
        except (OSError, IndexError) as exc:
            raise ArtifactUnavailableError("Artifact content unavailable") from exc
        return ArtifactFile(artifact, content)
