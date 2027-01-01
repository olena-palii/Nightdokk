import logging
from collections.abc import Collection, Mapping
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from functools import partial
from threading import Lock

from nightdokk.app.session_host import Spawn
from nightdokk.core.connection import AwakeClockPort, ConnectionPort
from nightdokk.core.ports import ProviderPort

_logger = logging.getLogger(__name__)
CHECK_EVERY = timedelta(seconds=10)
MUST_HOLD = timedelta(minutes=1)
_MISSED_CHECK = timedelta(seconds=25)
_ASLEEP = timedelta(seconds=1)


@dataclass(frozen=True)
class _Moment:
    time: datetime
    awake_seconds: float


def _awake(before: _Moment, now: _Moment) -> timedelta:
    return timedelta(seconds=now.awake_seconds - before.awake_seconds)


def _was_watched(before: _Moment, now: _Moment) -> bool:
    awake = _awake(before, now)
    return awake < _MISSED_CHECK and now.time - before.time - awake < _ASLEEP


@dataclass(frozen=True)
class _Seen:
    checked: _Moment
    holds_since: datetime | None
    broke_at: datetime | None
    unwatched: bool = False


def _after_answer(before: _Seen | None, reached: bool, now: _Moment) -> _Seen:
    if not reached:
        return _Seen(now, None, now.time)
    if before is not None and _was_watched(before.checked, now):
        return replace(before, checked=now, holds_since=before.holds_since or now.time)
    missed = before is None or _awake(before.checked, now) >= _MISSED_CHECK
    return _Seen(now, now.time, now.time, unwatched=missed)


class ConnectionWatch:
    def __init__(
        self,
        connection: ConnectionPort,
        providers: Mapping[str, ProviderPort],
        clock: AwakeClockPort,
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

    def _moment(self) -> _Moment:
        return _Moment(self._clock.now(), self._clock.awake_seconds())

    def _ask(self, name: str) -> None:
        reached = False
        try:
            reached = self._connection.reaches(self._providers[name].ai_host)
        except Exception:
            _logger.exception("The check of the connection of %s failed", name)
        finally:
            with self._lock:
                self._seen[name] = _after_answer(self._seen.get(name), reached, self._moment())
                self._under_way.discard(name)

    def holds(self, name: str) -> bool:
        seen = self._seen.get(name)
        if seen is None or seen.holds_since is None or name in self._under_way:
            return False
        held = seen.checked.time - seen.holds_since >= MUST_HOLD
        return held and _was_watched(seen.checked, self._moment())

    def broke_since(self, name: str, moment: datetime) -> bool:
        seen = self._seen.get(name)
        if seen is None or seen.broke_at is None:
            return False
        return seen.broke_at - moment >= (_MISSED_CHECK if seen.unwatched else timedelta())
