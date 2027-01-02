import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import partial

from nightdokk.app.recovery import refused_without_reset_at
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.core.models import LimitWindow
from nightdokk.core.ports import ProviderPort
from nightdokk.core.provider_limits import LimitAskerPort, LimitRequest

_logger = logging.getLogger(__name__)
WHILE_WORKING = timedelta(minutes=5)
WHILE_IDLE = timedelta(minutes=30)
RESET_MARGIN = timedelta(minutes=1)


@dataclass(frozen=True)
class LimitSource:
    asker: LimitAskerPort
    providers: Mapping[str, ProviderPort]
    image: str

    def requests(self) -> list[LimitRequest]:
        return [
            LimitRequest(name, self.image, provider.api_hosts, question)
            for name, provider in self.providers.items()
            if (question := provider.limit_question()) is not None
        ]


class LimitReader:
    def __init__(
        self,
        stores: SessionRepositories,
        host: SessionHost,
        source: LimitSource | None,
    ) -> None:
        self._stores = stores
        self._host = host
        self._asker = source.asker if source else None
        self._requests = source.requests() if source else []
        self._asked_at: dict[str, datetime] = {}
        self._under_way = False

    def tick(self) -> None:
        if self._asker is None or self._under_way:
            return
        due = self._due(self._host.clock.now())
        if not due:
            return
        self._under_way = True
        try:
            self._host.spawn(partial(self._ask_each, self._asker, due))
        except BaseException:
            self._under_way = False
            raise

    def _due(self, now: datetime) -> list[LimitRequest]:
        working = {session.provider for session in self._stores.sessions.list_running_sessions()}
        windows = self._stores.limits.list_limits()
        waiting = self._stores.sessions.list_resumable_sessions()

        def is_due(name: str) -> bool:
            asked = self._asked_at.get(name)
            if asked is None or asked > now:
                return True
            if now - asked >= (WHILE_WORKING if name in working else WHILE_IDLE):
                return True
            if any(
                session.provider == name
                and (refused_at := refused_without_reset_at(session.recovery)) is not None
                and asked < refused_at
                for session in waiting
            ):
                return True
            return any(
                window.provider == name
                and window.resets_at is not None
                and asked < window.resets_at + RESET_MARGIN <= now
                for window in windows
            )

        return [request for request in self._requests if is_due(request.provider)]

    def _ask_each(self, asker: LimitAskerPort, requests: list[LimitRequest]) -> None:
        try:
            if not self._host.execution.is_available():
                return
            for request in requests:
                self._ask(asker, request)
        finally:
            self._under_way = False

    def _ask(self, asker: LimitAskerPort, request: LimitRequest) -> None:
        asked = self._host.clock.now()
        self._asked_at[request.provider] = asked
        try:
            readings = asker.ask_limits(request)
            if len({reading.window_kind for reading in readings}) < len(readings):
                raise RuntimeError(f"{request.provider} named one window twice: {readings}")
            windows = [
                LimitWindow(
                    provider=request.provider,
                    account_id="default",
                    window_kind=reading.window_kind,
                    remaining_pct=reading.remaining_pct,
                    resets_at=reading.resets_at,
                    source="provider_telemetry",
                    updated_at=asked,
                )
                for reading in readings
            ]
            self._stores.limits.replace_telemetry(request.provider, asked, windows)
        except Exception:
            _logger.exception("The usage limits of %s could not be read", request.provider)
