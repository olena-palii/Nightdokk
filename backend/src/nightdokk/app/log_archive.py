import logging
import os
from collections.abc import Generator, Iterable
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID

from nightdokk.app.session_host import SessionHost
from nightdokk.app.stream_files import archive_stream

_logger = logging.getLogger(__name__)


@contextmanager
def _logged(session_id: UUID) -> Generator[None]:
    try:
        yield
    except Exception:
        _logger.exception("The log of session %s stays uncompressed", session_id)


class LogArchive:
    def __init__(self, host: SessionHost) -> None:
        self._storage = host.storage
        self._spawn = host.spawn

    def pending_path(self, session_id: UUID) -> Path:
        return self._storage.workspaces / str(session_id) / "stream.pending"

    def archive(self, session_id: UUID) -> None:
        stream = self._storage.artifacts / str(session_id) / "stream.jsonl"
        with _logged(session_id):
            self.pending_path(session_id).unlink(missing_ok=True)
            archive_stream(stream, self._storage.max_stream_bytes)

    def archive_left_over(self, session_ids: Iterable[UUID]) -> None:
        def archive_each() -> None:
            for session_id in session_ids:
                with _logged(session_id):
                    if not self._has_archive(session_id):
                        self.archive(session_id)

        self._spawn(archive_each)

    def _has_archive(self, session_id: UUID) -> bool:
        return "stream.jsonl.gz" in os.listdir(self._storage.artifacts / str(session_id))

    def folders_with_log(self) -> list[str]:
        return [log.parent.name for log in self._storage.artifacts.glob("*/stream.jsonl")]
