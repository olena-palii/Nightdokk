import logging
from collections.abc import Collection, Mapping
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from functools import partial
from threading import Lock

from nightdokk.app.session_host import Spawn
from nightdokk.core.connection import ConnectionPort
from nightdokk.core.ports import ClockPort, ProviderPort

_logger = logging.getLogger(__name__)
CHECK_EVERY = timedelta(seconds=10)
MUST_HOLD = timedelta(minutes=1)
_GAP = timedelta(minutes=1)


@dataclass(frozen=True)
class _Seen:
    checked_at: datetime
    holds_since: datetime | None
    broke_at: datetime | None
    unwatched: bool = False


def _after_answer(before: _Seen | None, reached: bool, now: datetime) -> _Seen:
    if not reached:
        return _Seen(now, None, now)
    if before is None or now - before.checked_at >= _GAP:
        return _Seen(now, now, now, unwatched=True)
    return replace(before, checked_at=now, holds_since=before.holds_since or now)


class ConnectionWatch:
    def __init__(
        self,
        connection: ConnectionPort,
        providers: Mapping[str, ProviderPort],
        clock: ClockPort,
        spawn: Spawn,
    ) -> None:
        self._connection = connection
        self._providers = providers
        self._clock = clock
        self._spawn = spawn
        self._lock = Lock()
        self._seen: dict[str, _Seen] = {}
        self._asked_at: dict[str, datetime] = {}
        self._under_way: set[str] = set()

    def check(self, names: Collection[str]) -> None:
        now = self._clock.now()
        for name in sorted(set(names) & self._providers.keys()):
            with self._lock:
                asked = self._asked_at.get(name)
                early = asked is not None and timedelta() <= now - asked < CHECK_EVERY
                if early or name in self._under_way:
                    continue
                self._asked_at[name] = now
                self._under_way.add(name)
            try:
                self._spawn(partial(self._ask, name))
            except Exception:
                self._under_way.discard(name)
                _logger.exception("The connection of %s could not be checked", name)

    def check_now(self, name: str) -> bool:
        with self._lock:
            if name in self._under_way:
                return False
            self._asked_at[name] = self._clock.now()
            self._under_way.add(name)
        self._ask(name)
        return True

    def _ask(self, name: str) -> None:
        reached = False
        try:
            reached = self._connection.reaches(self._providers[name].ai_host)
        except Exception:
            _logger.exception("The check of the connection of %s failed", name)
        finally:
            with self._lock:
                self._seen[name] = _after_answer(self._seen.get(name), reached, self._clock.now())
                self._under_way.discard(name)

    def holds(self, name: str) -> bool:
        seen, now = self._seen.get(name), self._clock.now()
        if seen is None or seen.holds_since is None or name in self._under_way:
            return False
        return now - seen.checked_at < _GAP and seen.checked_at - seen.holds_since >= MUST_HOLD

    def is_down(self, name: str) -> bool:
        seen = self._seen.get(name)
        return seen is not None and seen.holds_since is None

    def broke_since(self, name: str, moment: datetime) -> bool:
        seen = self._seen.get(name)
        if seen is None or seen.broke_at is None:
            return False
        return seen.broke_at - moment >= (_GAP if seen.unwatched else timedelta())
