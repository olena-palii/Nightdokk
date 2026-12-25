import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from threading import Event

from nightdokk.app.limits import LimitScheduler
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.stopping import StoppingError
from nightdokk.core.ports import ClockPort

_logger = logging.getLogger(__name__)
_QUOTA_REFRESH = timedelta(minutes=1)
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


@dataclass(frozen=True)
class Jobs:
    scheduler: LimitScheduler
    node: NodeWatch
    refresh_quotas: Callable[[], None]
    keep_database: Callable[[], None]
    fetch_branches: Callable[[], None]
    advance_workflows: Callable[[], None]
    run_checks: Callable[[], None]
    remove_containers: Callable[[], None]
    stop_containers: Callable[[], None]


class BackgroundLoop:
    def __init__(self, clock: ClockPort, jobs: Jobs) -> None:
        self._clock = clock
        self._jobs = jobs
        now = clock.now()
        self._next_node_check = now
        self._next_quotas = now + _QUOTA_REFRESH
        self._next_retention = now
        self._next_cleanup = now
        self._next_container_check = now

    def refresh_quotas(self) -> None:
        _guarded(self._jobs.refresh_quotas, "Provider quota refresh failed")
        self._next_quotas = self._clock.now() + _QUOTA_REFRESH

    def run(self, stopped: Event) -> None:
        while not stopped.wait(1):
            self.run_due()

    def run_due(self) -> None:
        jobs = self._jobs
        if self._clock.now() >= self._next_node_check:
            _guarded(jobs.node.check, "Podman check failed")
            self._next_node_check = self._clock.now() + _NODE_CHECK
        if jobs.node.down:
            jobs.scheduler.restart_silence()
        _guarded(jobs.scheduler.tick, "Limit scheduler tick failed")
        if self._clock.now() >= self._next_quotas:
            self.refresh_quotas()
        if self._clock.now() >= self._next_retention:
            ran = _guarded(jobs.keep_database, "Retention scheduler tick failed")
            self._next_retention = self._clock.now() + (_RETENTION if ran else _RETENTION_RETRY)
        if not jobs.node.down:
            self._run_with_podman()

    def _run_with_podman(self) -> None:
        jobs = self._jobs
        _guarded(jobs.fetch_branches, "Branch fetch scheduler tick failed")
        _guarded(jobs.advance_workflows, "Orchestrator scheduler tick failed")
        _guarded(jobs.run_checks, "Local checks tick failed")
        if self._clock.now() >= self._next_container_check:
            _guarded(jobs.stop_containers, "Unneeded containers could not be listed")
            self._next_container_check = self._clock.now() + _CONTAINER_CHECK
        if self._clock.now() >= self._next_cleanup:
            _guarded(jobs.remove_containers, "Container cleanup failed")
            self._next_cleanup = self._clock.now() + _CONTAINER_CLEANUP
