import logging
from collections.abc import Callable, Generator, Mapping
from contextlib import contextmanager
from datetime import datetime, timedelta
from uuid import UUID

from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.app.stops import is_stalled
from nightdokk.core.models import StopKind
from nightdokk.core.ports import ClockPort, LimitRepositoryPort, ProviderPort
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
_TICK_GAP = timedelta(minutes=1)


@contextmanager
def _one_session(session_id: UUID) -> Generator[None]:
    try:
        yield
    except StoppingError:
        raise
    except Exception:
        _logger.exception("The limit scheduler skipped session %s", session_id)


class QuotaRefresher:
    def __init__(self, limits: LimitRepositoryPort, providers: Mapping[str, ProviderPort]) -> None:
        self._limits = limits
        self._providers = providers

    def refresh(self) -> None:
        for provider in self._providers.values():
            for window in provider.fetch_quota():
                self._limits.upsert_limit(window)


class LimitScheduler:
    def __init__(
        self, sessions: SessionService, clock: ClockPort, attach: Callable[[UUID], None]
    ) -> None:
        self._sessions = sessions
        self._clock = clock
        self._attach = attach
        self._last_tick: datetime | None = None
        self._quiet_from = clock.now()

    def tick(self) -> None:
        now = self._clock.now()
        if self._last_tick is None or now - self._last_tick > _TICK_GAP:
            self._quiet_from = now
        self._last_tick = now
        for session in self._sessions.list_sessions(state=SessionState.PAUSED_LIMIT):
            if session.paused_limit is not None and session.paused_limit.resume_at <= now:
                with _one_session(session.id):
                    self._resume(session.id)
        quiet_from = self._quiet_from
        for session in self._sessions.list_sessions(state=SessionState.RUNNING):
            if is_stalled(session, now, quiet_from):
                with _one_session(session.id):
                    self._sessions.stop(
                        session.id,
                        StopKind.STALLED,
                        lambda current: is_stalled(current, now, quiet_from),
                    )

    def _resume(self, session_id: UUID) -> None:
        try:
            self._sessions.resume_limit(session_id)
        except StoppingError:
            raise
        except Exception as exc:
            _logger.exception("Session %s could not resume", session_id)
            self._sessions.postpone_resume(session_id, str(exc))
        else:
            self._attach(session_id)
