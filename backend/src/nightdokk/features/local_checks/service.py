import logging
from collections import deque
from contextlib import AbstractContextManager
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from functools import partial
from threading import Event, Lock, Timer
from typing import Protocol
from uuid import UUID, uuid4

from nightdokk.app.check_logs import check_log, write_check_log
from nightdokk.app.containers_in_use import ContainersInUse
from nightdokk.app.session_host import SessionStorage, Spawn
from nightdokk.core.egress import egress_policy
from nightdokk.core.ports import ClockPort, ContainerSpec, ExecutionNodePort, VcsPort
from nightdokk.core.session_files import SessionFilesPort
from nightdokk.features.local_checks.models import NIGHTDOKK_CHECKS, CheckSet, PendingCheck, verdict
from nightdokk.features.local_checks.ports import CheckRepositoryPort

_logger = logging.getLogger(__name__)

LOG_LINES = 5000
RETRY_AFTER = timedelta(minutes=10)
STOP_AGAIN_AFTER = timedelta(seconds=10)


class CheckHost(Protocol):
    @property
    def execution(self) -> ExecutionNodePort: ...

    @property
    def vcs(self) -> VcsPort: ...

    @property
    def files(self) -> SessionFilesPort: ...

    @property
    def clock(self) -> ClockPort: ...

    @property
    def storage(self) -> SessionStorage: ...

    @property
    def spawn(self) -> Spawn: ...

    @property
    def in_use(self) -> ContainersInUse: ...


class StartGatePort(Protocol):
    def starting(self) -> AbstractContextManager[None]: ...


@dataclass(frozen=True)
class CheckRuntime:
    host: CheckHost
    starts: StartGatePort
    spawn: Spawn


@dataclass(frozen=True)
class CheckSettings:
    checks: CheckSet
    image: str
    node_id: UUID
    time_limit: timedelta = timedelta(minutes=60)


def nightdokk_settings(image: str, node_id: UUID) -> CheckSettings:
    return CheckSettings(NIGHTDOKK_CHECKS, image, node_id)


@dataclass(frozen=True)
class _Running:
    pending: PendingCheck
    container: str
    stop_from: datetime


@dataclass(frozen=True)
class _Finished:
    output: tuple[str, ...]
    exit_code: int | None
    timed_out: bool


class LocalChecks:
    def __init__(
        self,
        repository: CheckRepositoryPort,
        runtime: CheckRuntime,
        settings: CheckSettings,
    ) -> None:
        self._repository = repository
        self._host = runtime.host
        self._starts = runtime.starts
        self._settings = settings
        self._spawn = runtime.spawn
        self._lock = Lock()
        self._busy = False
        self._running: _Running | None = None
        self._retry_at: dict[tuple[UUID, str], datetime] = {}

    def tick(self) -> None:
        with self._lock:
            if self._busy:
                self._stop_unneeded()
                return
            pending = self._next()
            if pending is None:
                return
            self._busy = True
        try:
            self._spawn(partial(self._check, pending))
        except BaseException:
            with self._lock:
                self._busy = False
            raise

    def _stop_unneeded(self) -> None:
        running, now = self._running, self._host.clock.now()
        if running is None or now < running.stop_from:
            return
        if running.pending not in self._repository.pending_checks():
            self._running = replace(running, stop_from=now + STOP_AGAIN_AFTER)
            self._stop(running.container)

    def _next(self) -> PendingCheck | None:
        now = self._host.clock.now()
        pending_checks = self._repository.pending_checks()
        waiting = {(pending.run_id, pending.commit) for pending in pending_checks}
        self._retry_at = {key: at for key, at in self._retry_at.items() if key in waiting}
        return next(
            (
                pending
                for pending in pending_checks
                if self._retry_at.get((pending.run_id, pending.commit), now) <= now
            ),
            None,
        )

    def _check(self, pending: PendingCheck) -> None:
        key = (pending.run_id, pending.commit)
        try:
            passed = self._run(pending)
            if passed is not None:
                self._repository.record_verdict(pending.run_id, pending.commit, passed=passed)
        except Exception:
            _logger.exception(
                "The checks of commit %s in run %s left no verdict", pending.commit, pending.run_id
            )
            with self._lock:
                self._retry_at[key] = self._host.clock.now() + RETRY_AFTER
        else:
            with self._lock:
                self._retry_at.pop(key, None)
        finally:
            with self._lock:
                self._busy = False

    def _run(self, pending: PendingCheck) -> bool | None:
        check_id, files = uuid4(), self._host.files
        workspace = files.start_check(check_id)
        try:
            self._host.vcs.clone_commit(pending.repository, pending.commit, workspace)
            if pending not in self._repository.pending_checks():
                return None
            artifacts = files.create_check_artifacts(check_id)
            manifests = self._host.vcs.manifest_names(pending.repository)
            spec = ContainerSpec(
                check_id,
                self._settings.node_id,
                self._settings.image,
                workspace,
                artifacts,
                ("/bin/sh", "-c", self._settings.checks.script()),
                provider=None,
                egress=egress_policy(frozenset(), None, manifests),
            )
            with self._host.in_use.using(check_id):
                finished = self._container(pending, spec)
        finally:
            files.delete_check(check_id)
        passed = verdict(finished.exit_code, timed_out=finished.timed_out)
        self._write_log(pending, finished, passed)
        if passed is None:
            raise RuntimeError(
                f"The checks stopped with exit code {finished.exit_code}, so they have no verdict"
            )
        return passed

    def _container(self, pending: PendingCheck, spec: ContainerSpec) -> _Finished:
        execution = self._host.execution
        with self._starts.starting():
            container = execution.start_container(spec)
        with self._lock:
            self._running = _Running(pending, container, self._host.clock.now())
        timed_out = Event()

        def stop() -> None:
            if self._still_runs(container):
                timed_out.set()
                self._stop(container)

        timer = Timer(self._settings.time_limit.total_seconds(), stop)
        timer.daemon = True
        timer.start()
        output: deque[str] = deque(maxlen=LOG_LINES)
        try:
            output.extend(line.rstrip("\n") for line in execution.stream_logs(container))
            exit_code = execution.inspect_container(container).exit_code
        finally:
            timer.cancel()
            timer.join()
            with self._lock:
                self._running = None
            self._stop(container)
            execution.remove_container(container)
        return _Finished(tuple(output), exit_code, timed_out.is_set())

    def _still_runs(self, container: str) -> bool:
        try:
            return self._host.execution.inspect_container(container).running
        except Exception:
            _logger.exception("Could not look at check container %s", container)
            return True

    def _stop(self, container: str) -> None:
        try:
            self._host.execution.stop_container(container)
        except Exception:
            _logger.exception("Could not stop check container %s", container)

    def _write_log(self, pending: PendingCheck, finished: _Finished, passed: bool | None) -> None:
        if finished.timed_out:
            summary = f"The checks did not finish within {self._settings.time_limit}."
        elif passed is None:
            summary = f"The checks stopped with exit code {finished.exit_code}, so no verdict."
        elif passed:
            summary = "The checks passed."
        else:
            summary = "A check failed."
        lines = (f"Checks of commit {pending.commit}", *finished.output, summary)
        path = check_log(self._host.storage.artifacts, pending.run_id, pending.commit)
        write_check_log(path, lines)
