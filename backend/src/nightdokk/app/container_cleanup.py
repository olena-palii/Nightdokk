import logging
from collections import Counter
from collections.abc import Callable, Generator
from contextlib import contextmanager
from datetime import datetime, timedelta
from functools import partial
from uuid import UUID

from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.core.models import Session
from nightdokk.core.ports import ContainerInfo
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
_READING = (SessionState.PROVISIONING, SessionState.RUNNING)
_TRY_AGAIN = tuple(timedelta(seconds=seconds) for seconds in (10, 30, 60, 300))
REPORT_TRIES = 3


@contextmanager
def _logged(session_id: UUID) -> Generator[None]:
    try:
        yield
    except StoppingError:
        raise
    except Exception:
        _logger.exception("A container of session %s could not be removed", session_id)


class ContainerCleanup:
    def __init__(self, sessions: SessionService) -> None:
        self._sessions = sessions
        self._execution = sessions.host.execution
        self._clock = sessions.host.clock
        self._failures: dict[UUID | None, tuple[int, datetime]] = {}
        self._reports_missed: Counter[str] = Counter()

    def sessions_not_stopped(self) -> frozenset[UUID]:
        return frozenset(owner for owner in self._failures if owner is not None)

    def stop_unneeded(self) -> None:
        containers = self._execution.list_managed_containers()
        in_use = self._sessions.host.in_use
        unused = [found for found in containers if found.session_id not in in_use]
        owners = {found.session_id for found in unused}
        known = {session_id for session_id in owners if self._knows(session_id)}
        live = {
            found.session_id
            for found in unused
            if found.running or found.network_open or not found.started
        }
        waiting = {None, *live, *(owners - known)}
        self._failures = {key: value for key, value in self._failures.items() if key in waiting}
        stop = self._sessions.containers.stop_unneeded
        for session_id in known & live:
            self._try(session_id, partial(self._sessions.change_containers, session_id, stop))
        for container in unused:
            if container.session_id not in known:
                discard = partial(self._sessions.containers.discard_unknown, container)
                self._try(container.session_id, discard)
        self._try(None, self._execution.remove_abandoned_networks)

    def _knows(self, session_id: UUID) -> bool:
        try:
            self._sessions.get_session(session_id)
        except LookupError:
            return False
        return True

    def _try(self, owner: UUID | None, stop: Callable[[], None]) -> None:
        failures, not_before = self._failures.get(owner, (0, self._clock.now()))
        if self._clock.now() < not_before:
            return
        try:
            stop()
        except StoppingError:
            raise
        except Exception:
            wait = _TRY_AGAIN[min(failures, len(_TRY_AGAIN) - 1)]
            self._failures[owner] = (failures + 1, self._clock.now() + wait)
            what = "An abandoned network" if owner is None else f"A container of {owner}"
            _logger.exception("%s is not removed yet, next try in %s", what, wait)
        else:
            self._failures.pop(owner, None)

    def remove_finished(self) -> None:
        ended = [found for found in self._execution.list_managed_containers() if not found.running]
        self._reports_missed = Counter(
            {found.id: self._reports_missed[found.id] for found in ended}
        )
        known = {owner for owner in {found.session_id for found in ended} if self._knows(owner)}
        for session_id in known:
            with _logged(session_id):
                self._sessions.change_containers(session_id, self._remove_ended)

    def _remove_ended(self, session: Session) -> None:
        if session.state in _READING:
            return
        for container in self._sessions.containers.of_session(session.id):
            if not container.running:
                with _logged(session.id):
                    self._remove(container)

    def _remove(self, container: ContainerInfo) -> None:
        if not self._sessions.containers.close_network(container.session_id, container.id):
            self._reports_missed[container.id] += 1
            if self._reports_missed[container.id] < REPORT_TRIES:
                return
        self._sessions.containers.remove(container)
