from collections.abc import Callable, Mapping
from datetime import datetime, timedelta
from uuid import UUID

from nightdokk.app.sessions import SessionService
from nightdokk.app.stops import is_stalled
from nightdokk.core.models import StopKind
from nightdokk.core.ports import ClockPort, LimitRepositoryPort, ProviderPort
from nightdokk.core.state_machine import SessionState

_TICK_GAP = timedelta(minutes=1)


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
                self._sessions.resume_limit(session.id)
                self._attach(session.id)
        quiet_from = self._quiet_from
        for session in self._sessions.list_sessions(state=SessionState.RUNNING):
            if is_stalled(session, now, quiet_from):
                self._sessions.stop(
                    session.id,
                    StopKind.STALLED,
                    lambda current: is_stalled(current, now, quiet_from),
                )
