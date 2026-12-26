import logging
from collections.abc import Iterable
from pathlib import Path
from uuid import UUID

from nightdokk.app.session_host import SessionHost
from nightdokk.app.stream_files import archive_stream

_logger = logging.getLogger(__name__)


class LogArchive:
    def __init__(self, host: SessionHost) -> None:
        self._storage = host.storage
        self._spawn = host.spawn

    def pending_path(self, session_id: UUID) -> Path:
        return self._storage.workspaces / str(session_id) / "stream.pending"

    def archive(self, session_id: UUID, *, keep_existing: bool = False) -> None:
        stream = self._storage.artifacts / str(session_id) / "stream.jsonl"
        limit = self._storage.max_stream_bytes
        try:
            self.pending_path(session_id).unlink(missing_ok=True)
            archive_stream(stream, limit, keep_existing=keep_existing)
        except Exception:
            _logger.exception("The log of session %s stays uncompressed", session_id)

    def archive_left_over(self, session_ids: Iterable[UUID]) -> None:
        def archive_each() -> None:
            for session_id in session_ids:
                self.archive(session_id, keep_existing=True)

        self._spawn(archive_each)

    def folders_with_log(self) -> list[str]:
        return [log.parent.name for log in self._storage.artifacts.glob("*/stream.jsonl")]
