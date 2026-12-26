import gzip
import io
import json
import logging
import os
import stat
import zlib
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID, uuid4

from nightdokk.core.models import Artifact, Session
from nightdokk.core.ports import (
    ArtifactRepositoryPort,
    ClockPort,
    EventRepositoryPort,
    ProviderEvent,
    ProviderPort,
    WarningEvent,
)

_logger = logging.getLogger(__name__)

OUTPUT_FULL = "Session output limit exceeded"


def open_without_symlinks(path: str, flags: int) -> int:
    return os.open(path, flags | os.O_NOFOLLOW, 0o600)


def open_regular_file(path: str, flags: int) -> int:
    descriptor = open_without_symlinks(path, flags | os.O_NONBLOCK)
    if not stat.S_ISREG(os.fstat(descriptor).st_mode):
        os.close(descriptor)
        raise OSError(f"{path} is not a regular file")
    return descriptor


def recover_pending_line(pending: Path, stream: Path, session: Session) -> None:
    if not pending.exists():
        return
    with open(pending, encoding="utf-8", opener=open_without_symlinks) as checkpoint:
        container_id, offset, prior_size = checkpoint.read().splitlines()
    if session.container_id == container_id and session.stream_line_offset == int(offset):
        with open(stream, "ab", opener=open_without_symlinks) as output:
            output.truncate(int(prior_size))
    pending.unlink()


def append_pending_line(pending: Path, stream: Path, raw: bytes, checkpoint: str) -> None:
    temporary = pending.with_suffix(".pending.tmp")
    with open(temporary, "w", encoding="utf-8", opener=open_without_symlinks) as output:
        output.write(checkpoint)
        output.flush()
        os.fsync(output.fileno())
    temporary.replace(pending)
    with open(stream, "ab", opener=open_without_symlinks) as output:
        output.write(raw)
        output.flush()
        os.fsync(output.fileno())


def archive_holds(archive: Path, content: bytes) -> bool:
    with open(archive, "rb", opener=open_regular_file) as source:
        limit = 2 * len(content) + 1024
        packed = source.read(limit + 1)
    if len(packed) > limit:
        return False
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(packed)) as unpacked:
            return unpacked.read(len(content) + 1) == content
    except (EOFError, zlib.error):
        return False


def archive_stream(stream: Path, max_bytes: int) -> None:
    if not stream.exists():
        return
    with open(stream, "rb", opener=open_regular_file) as source:
        content = source.read(max_bytes + 1)
    if len(content) > max_bytes:
        raise OSError(f"{stream} is larger than the {max_bytes} bytes a log can reach")
    archive = stream.with_suffix(".jsonl.gz")
    if not archive.exists():
        temporary = stream.with_suffix(".jsonl.gz.tmp")
        temporary.unlink(missing_ok=True)
        with (
            open(temporary, "xb", opener=open_without_symlinks) as output,
            gzip.GzipFile(fileobj=output, mode="wb") as target,
        ):
            target.write(content)
        temporary.replace(archive)
    elif not archive_holds(archive, content):
        raise OSError(f"{archive} already holds a different log, so both files stay")
    stream.unlink()


def archive_session_log(pending: Path, stream: Path, max_bytes: int) -> None:
    try:
        pending.unlink(missing_ok=True)
        archive_stream(stream, max_bytes)
    except OSError:
        _logger.exception("The log %s could not be compressed", stream)


_MAX_WARNINGS = 20
_TRUNCATED_SHAPE = "(truncated)"


def new_warnings(
    parsed: Iterable[ProviderEvent], events: EventRepositoryPort, session_id: UUID
) -> list[str]:
    shapes = dict.fromkeys(e.shape for e in parsed if isinstance(e, WarningEvent))
    if not shapes:
        return []
    shown = [
        json.loads(e.payload_json)["shape"] for e in events.list_events(session_id, kind="warning")
    ]
    if _TRUNCATED_SHAPE in shown:
        return []
    fresh = [shape for shape in shapes if shape not in shown]
    room = _MAX_WARNINGS - len(shown)
    return fresh if len(fresh) <= room else [*fresh[:room], _TRUNCATED_SHAPE]


def check_upload_name(name: str) -> None:
    if Path(name).name != name or name in {"", ".", ".."}:
        raise ValueError("Upload name must be a filename")


def write_upload(directory: Path, name: str, content: bytes) -> tuple[UUID, str]:
    check_upload_name(name)
    artifact_id = uuid4()
    relative = f"{artifact_id}-{name}"
    with open(directory / relative, "xb", opener=open_without_symlinks) as output:
        output.write(content)
    return artifact_id, relative


@dataclass(frozen=True)
class ReplyFile:
    name: str
    mime_type: str
    content: bytes


@dataclass(frozen=True)
class UploadStore:
    artifacts: ArtifactRepositoryPort
    clock: ClockPort

    def store(self, directory: Path, session_id: UUID, upload: ReplyFile) -> str:
        artifact_id, relative = write_upload(directory, upload.name, upload.content)
        self.artifacts.add_artifact(
            Artifact(
                id=artifact_id,
                session_id=session_id,
                direction="user_input",
                relative_path=relative,
                mime_type=upload.mime_type,
                size_bytes=len(upload.content),
                created_at=self.clock.now(),
            )
        )
        return f"/artifacts/{relative}"

    def store_all(
        self, directory: Path, session_id: UUID, uploads: tuple[ReplyFile, ...]
    ) -> list[str]:
        for upload in uploads:
            check_upload_name(upload.name)
        stored: list[str] = []
        try:
            for upload in uploads:
                stored.append(self.store(directory, session_id, upload))
        except BaseException:
            for path in stored:
                (directory / path.removeprefix("/artifacts/")).unlink(missing_ok=True)
            raise
        return stored


@dataclass(frozen=True)
class LogReader:
    session_id: UUID
    container_id: str
    provider: ProviderPort
    stream: Path


@dataclass(frozen=True)
class OutputLine:
    index: int
    raw: bytes
    events: tuple[ProviderEvent, ...]


@dataclass(frozen=True)
class OutputLimits:
    events: EventRepositoryPort
    max_events: int
    max_bytes: int

    def is_full(self, reader: LogReader, line: OutputLine) -> bool:
        size = reader.stream.stat().st_size if reader.stream.exists() else 0
        if size + len(line.raw) > self.max_bytes:
            return True
        warnings = new_warnings(line.events, self.events, reader.session_id)
        others = sum(not isinstance(event, WarningEvent) for event in line.events)
        return (
            self.events.count_events(reader.session_id) + len(warnings) + others > self.max_events
        )
