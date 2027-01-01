import gzip
import json
import os
import stat
import sys
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID, uuid4

from nightdokk.core.connection import ConnectionLostEvent
from nightdokk.core.models import Artifact, Session
from nightdokk.core.ports import (
    ArtifactRepositoryPort,
    ClockPort,
    CompletedEvent,
    ConversationLostEvent,
    ErrorEvent,
    EventRepositoryPort,
    ProviderEvent,
    ProviderPort,
    RateLimitEvent,
    RetryEvent,
    StopEvent,
    WaitingInputEvent,
    WarningEvent,
)

OUTPUT_FULL = "Session output limit exceeded"
_CHUNK_BYTES = 1024 * 1024


def open_without_symlinks(path: str, flags: int) -> int:
    return os.open(path, flags | os.O_NOFOLLOW, 0o600)


@dataclass(frozen=True)
class _Place:
    start: int
    added: bytes
    tail_from: int
    replayed_to: int | None = None


class SavedLog:
    def __init__(self, stream: Path, pending: Path) -> None:
        self._stream = stream
        self._pending = pending
        self._marked: int | None = None
        self._tail_from = 0
        self._replayed_to: int | None = None

    def open(self, session: Session) -> None:
        if not self._pending.exists():
            return
        with open(self._pending, encoding="utf-8", opener=open_without_symlinks) as checkpoint:
            container_id, *numbers = checkpoint.read().splitlines()
        offset, tail_from, *write = map(int, numbers)
        if session.container_id == container_id and session.stream_line_offset == offset:
            self._marked, self._tail_from, self._replayed_to = offset, tail_from, tail_from
            before, after = write or (tail_from, sys.maxsize)
            self._remove_unfinished(before, after)
        else:
            self._pending.unlink()

    def _remove_unfinished(self, before: int, after: int) -> None:
        if before < self.size() < after:
            with open(self._stream, "ab", opener=open_without_symlinks) as output:
                output.truncate(before)

    def size(self) -> int:
        return self._stream.stat().st_size if self._stream.exists() else 0

    def _find(self, raw: bytes, start: int) -> tuple[int, int] | None:
        if not self._stream.exists():
            return None
        with open(self._stream, "rb", opener=open_without_symlinks) as saved:
            saved.seek(start)
            for line in saved:
                if line.rstrip(b"\n") == raw.rstrip(b"\n"):
                    return start, start + len(line)
                start += len(line)
        return None

    def _ends_within_a_line(self) -> bool:
        if not self.size():
            return False
        with open(self._stream, "rb", opener=open_without_symlinks) as saved:
            saved.seek(-1, os.SEEK_END)
            return saved.read() != b"\n"

    def _place(self, raw: bytes, session: Session) -> _Place:
        same_tail = self._marked == session.stream_line_offset
        tail_from = self._tail_from if same_tail else self.size()
        replayed_to = self._replayed_to if same_tail else None
        if replayed_to is not None and (found := self._find(raw, replayed_to)):
            return _Place(found[0], b"", tail_from, found[1])
        added = b"\n" + raw if self._ends_within_a_line() else raw
        return _Place(self.size() + len(added) - len(raw), added, tail_from)

    def grows_by(self, raw: bytes, session: Session) -> int:
        return len(self._place(raw, session).added)

    def _announce(self, session: Session, place: _Place) -> None:
        temporary = self._pending.with_suffix(".pending.tmp")
        size = self.size()
        numbers = session.stream_line_offset, place.tail_from, size, size + len(place.added)
        with open(temporary, "w", encoding="utf-8", opener=open_without_symlinks) as output:
            output.write("\n".join(map(str, (session.container_id, *numbers))))
            output.flush()
            os.fsync(output.fileno())
        temporary.replace(self._pending)

    def save(self, raw: bytes, session: Session) -> int:
        place = self._place(raw, session)
        self._marked, self._tail_from = session.stream_line_offset, place.tail_from
        self._replayed_to = place.replayed_to
        if place.added:
            self._announce(session, place)
            self.append(place.added)
        return place.start

    def append(self, added: bytes) -> None:
        with open(self._stream, "ab", opener=open_without_symlinks) as output:
            output.write(added)
            output.flush()
            os.fsync(output.fileno())


def _open_log(path: str, flags: int) -> int:
    return open_without_symlinks(path, flags | os.O_NONBLOCK)


def _compress(stream: Path, temporary: Path, max_bytes: int) -> None:
    with (
        open(stream, "rb", opener=_open_log) as source,
        open(temporary, "xb", opener=open_without_symlinks) as output,
    ):
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError(f"Not a regular file: {stream}")
        with gzip.GzipFile(fileobj=output, mode="wb") as target:
            while chunk := source.read(_CHUNK_BYTES):
                if source.tell() > max_bytes:
                    raise ValueError(f"The log is over {max_bytes} bytes: {stream}")
                target.write(chunk)
        output.flush()
        os.fsync(output.fileno())


def archive_stream(stream: Path, max_bytes: int, *, keep_existing: bool = False) -> None:
    if not stream.exists():
        return
    temporary = stream.with_suffix(".jsonl.gz.tmp")
    temporary.unlink(missing_ok=True)
    try:
        _compress(stream, temporary, max_bytes)
        archive = stream.with_suffix(".jsonl.gz")
        if keep_existing:
            os.link(temporary, archive)
        else:
            temporary.replace(archive)
    finally:
        temporary.unlink(missing_ok=True)
    stream.unlink()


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
    saved: SavedLog


_ENDING = (
    WaitingInputEvent,
    RateLimitEvent,
    RetryEvent,
    StopEvent,
    CompletedEvent,
    ConnectionLostEvent,
    ConversationLostEvent,
    ErrorEvent,
    ConversationLostEvent,
)


@dataclass(frozen=True)
class OutputLine:
    index: int
    raw: bytes
    events: tuple[ProviderEvent, ...]

    def ending(self) -> ProviderEvent | None:
        return next((event for event in self.events if isinstance(event, _ENDING)), None)

    def is_surely_from_the_agent(self) -> bool:
        return any(not isinstance(event, WarningEvent) for event in self.events)


@dataclass(frozen=True)
class OutputLimits:
    events: EventRepositoryPort
    max_events: int
    max_bytes: int

    def is_full(self, reader: LogReader, line: OutputLine, session: Session) -> bool:
        size = reader.saved.size()
        if (
            size > self.max_bytes
            or size + reader.saved.grows_by(line.raw, session) > self.max_bytes
        ):
            return True
        warnings = new_warnings(line.events, self.events, reader.session_id)
        others = sum(not isinstance(event, WarningEvent) for event in line.events)
        return (
            self.events.count_events(reader.session_id) + len(warnings) + others > self.max_events
        )
