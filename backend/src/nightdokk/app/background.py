import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from functools import partial
from threading import Event
from typing import Protocol

from nightdokk.app.limit_reader import LimitReader
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.core.connection import ConnectionsPort
from nightdokk.core.ports import ClockPort, NodeUnavailableError, SessionRepositoryPort
from nightdokk.core.state_machine import SessionState

_logger = logging.getLogger(__name__)
_LIMITS_CHECK = timedelta(seconds=10)
_CONTAINER_CLEANUP = timedelta(hours=1)
_NODE_CHECK = timedelta(seconds=10)
_CONTAINER_CHECK = timedelta(seconds=10)
_RETENTION = timedelta(days=1)
_RETENTION_RETRY = timedelta(minutes=5)


def _guarded(job: Callable[[], None], failure: str) -> bool:
    try:
        job()
    except StoppingError:
        _logger.info("Skipped because Nightdokk is stopping: %s", failure)
        return False
    except Exception:
        _logger.exception(failure)
        return False
    return True


class KeepAwake:
    def __init__(
        self,
        sessions: SessionRepositoryPort,
        node: NodeWatch,
        hold: Callable[[bool], None],
    ) -> None:
        self._sessions = sessions
        self._node = node
        self._hold = hold

    def tick(self) -> None:
        self._hold(self._sessions.has_working_session() and not self._node.down)

    def run(self, stopped: Event) -> None:
        while not stopped.wait(1):
            _guarded(self.tick, "The computer could not be kept awake")
        self._hold(False)


class KeepChecking:
    def __init__(self, sessions: SessionService, connections: ConnectionsPort) -> None:
        self._sessions = sessions
        self._connections = connections

    def tick(self) -> None:
        running = self._sessions.list_sessions(state=SessionState.RUNNING)
        waiting = self._sessions.list_resumable_sessions()
        self._connections.check({session.provider for session in (*running, *waiting)})

    def run(self, stopped: Event) -> None:
        while not stopped.wait(1):
            _guarded(self.tick, "The connections could not be checked")


class Beside(Protocol):
    def run(self, stopped: Event) -> None: ...


class KeepReadingLimits:
    def __init__(self, reader: LimitReader) -> None:
        self._reader = reader

    def run(self, stopped: Event) -> None:
        while not stopped.wait(_LIMITS_CHECK.total_seconds()):
            _guarded(self._reader.tick, "The usage limits could not be read")


@dataclass(frozen=True)
class Jobs:
    recover: Callable[[], None]
    scheduler: LimitScheduler
    node: NodeWatch
    keep_database: Callable[[], None]
    fetch_branches: Callable[[], None]
    advance_workflows: Callable[[], None]
    run_checks: Callable[[], None]
    remove_containers: Callable[[], None]
    stop_containers: Callable[[], None]
    carry_out_actions: Callable[[], None]


class BackgroundLoop:
    def __init__(self, clock: ClockPort, jobs: Jobs) -> None:
        self._clock = clock
        self._jobs = jobs
        self._recovered = False
        self._reported_wait = False
        now = clock.now()
        self._next_node_check = now
        self._next_retention = now
        self._next_cleanup = now
        self._next_container_check = now

    def run(self, stopped: Event, tried_to_recover: Event) -> None:
        self._check_node()
        tried_to_recover.set()
        while not stopped.wait(1):
            self.run_due()

    def _check_node(self) -> None:
        if not self._recovered:
            _guarded(self._jobs.node.check, "Podman check failed")
            self._recovered = self._recovers()
        _guarded(self._jobs.node.check, "Podman check failed")
        _guarded(self._jobs.node.save_heartbeat, "The node's heartbeat could not be saved")
        self._next_node_check = self._clock.now() + _NODE_CHECK

    def _recovers(self) -> bool:
        try:
            self._jobs.recover()
        except NodeUnavailableError:
            if not self._reported_wait:
                _logger.warning("Podman does not answer, so the sessions wait to be recovered")
            self._reported_wait = True
            return False
        except Exception:
            _logger.exception("The sessions could not be recovered")
            return False
        return True

    def _watch_sessions(self) -> None:
        down = self._jobs.node.down
        if down:
            self._jobs.scheduler.restart_silence()
        tick = partial(self._jobs.scheduler.tick, node_down=down)
        _guarded(tick, "Limit scheduler tick failed")

    def run_due(self) -> None:
        jobs = self._jobs
        if self._clock.now() >= self._next_node_check:
            self._check_node()
        if self._recovered:
            self._watch_sessions()
        if self._clock.now() >= self._next_retention:
            ran = _guarded(jobs.keep_database, "Retention scheduler tick failed")
            self._next_retention = self._clock.now() + (_RETENTION if ran else _RETENTION_RETRY)
        if self._recovered and not jobs.node.down:
            self._run_with_podman()

    def _run_with_podman(self) -> None:
        jobs = self._jobs
        _guarded(jobs.fetch_branches, "Branch fetch scheduler tick failed")
        _guarded(jobs.advance_workflows, "Orchestrator scheduler tick failed")
        _guarded(jobs.run_checks, "Local checks tick failed")
        if self._clock.now() >= self._next_container_check:
            _guarded(jobs.carry_out_actions, "Waiting actions could not be listed")
            _guarded(jobs.stop_containers, "Unneeded containers could not be listed")
            self._next_container_check = self._clock.now() + _CONTAINER_CHECK
        if self._clock.now() >= self._next_cleanup:
            _guarded(jobs.remove_containers, "Container cleanup failed")
            self._next_cleanup = self._clock.now() + _CONTAINER_CLEANUP
