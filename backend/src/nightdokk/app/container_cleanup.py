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
        self._failures: dict[UUID, tuple[int, datetime]] = {}
        self._left_over: set[str] = set()
        self._unstarted: set[str] = set()
        self._reports_missed: Counter[str] = Counter()

    def stop_left_over(self) -> None:
        self._left_over = {found.id for found in self._execution.list_managed_containers()}
        self.stop_unneeded()

    def sessions_not_stopped(self) -> frozenset[UUID]:
        return frozenset(self._failures)

    def stop_unneeded(self) -> None:
        live = [
            container
            for container in self._execution.list_managed_containers()
            if container.running or container.network_open or not container.started
        ]
        owners = {container.session_id for container in live}
        self._failures = {key: value for key, value in self._failures.items() if key in owners}
        known = {session_id for session_id in owners if self._knows(session_id)}
        stop = self._sessions.containers.stop_unneeded
        for session_id in known:
            self._try(session_id, partial(self._sessions.change_containers, session_id, stop))
        for container in live:
            if container.id in self._left_over and container.session_id not in known:
                stop_it = (
                    self._execution.stop_container
                    if container.started
                    else self._execution.discard_container
                )
                self._try(container.session_id, partial(stop_it, container.id))

    def _knows(self, session_id: UUID) -> bool:
        try:
            self._sessions.get_session(session_id)
        except LookupError:
            return False
        return True

    def _try(self, session_id: UUID, stop: Callable[[], None]) -> None:
        failures, not_before = self._failures.get(session_id, (0, self._clock.now()))
        if self._clock.now() < not_before:
            return
        try:
            stop()
        except StoppingError:
            raise
        except Exception:
            wait = _TRY_AGAIN[min(failures, len(_TRY_AGAIN) - 1)]
            self._failures[session_id] = (failures + 1, self._clock.now() + wait)
            _logger.exception("Session %s keeps a container, next try in %s", session_id, wait)
        else:
            self._failures.pop(session_id, None)

    def remove_finished(self) -> None:
        ended = [found for found in self._execution.list_managed_containers() if not found.running]
        self._reports_missed = Counter(
            {found.id: self._reports_missed[found.id] for found in ended}
        )
        known = {owner for owner in {found.session_id for found in ended} if self._knows(owner)}
        for session_id in known:
            with _logged(session_id):
                self._sessions.change_containers(session_id, self._remove_ended)
        others = [found for found in ended if found.session_id not in known]
        for found in others:
            if found.id in self._left_over:
                with _logged(found.session_id):
                    self._execution.remove_container(found.id)
        unstarted = {found.id for found in others if not found.started}
        abandoned = unstarted & self._unstarted
        self._left_over |= {found.id for found in others if found.started} | abandoned
        self._unstarted = unstarted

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
        self._execution.remove_container(container.id)
