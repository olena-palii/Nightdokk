import logging
from collections.abc import Callable
from uuid import UUID

from nightdokk.core.models import Session

_logger = logging.getLogger(__name__)


class UnsavedFailedStartError(Exception):
    def __init__(self, error: str) -> None:
        super().__init__(f"The start failed, and that is not saved yet: {error}")


class FailedStarts:
    def __init__(self, save: Callable[[UUID, str], Session | None]) -> None:
        self._save = save
        self._unsaved: dict[UUID, str] = {}

    def note_unsaved(self, session_id: UUID, error: str) -> None:
        self._unsaved[session_id] = error
        _logger.exception("The failed start of session %s is not saved yet", session_id)

    def save_again(self) -> None:
        for session_id, error in self._unsaved.copy().items():
            try:
                settled = self._save(session_id, error) is not None
            except Exception as exc:
                _logger.warning("Session %s is still not saved as failed: %s", session_id, exc)
                continue
            if settled:
                del self._unsaved[session_id]
