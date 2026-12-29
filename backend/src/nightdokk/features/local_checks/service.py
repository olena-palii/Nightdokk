import logging
import shutil
from collections import deque
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import partial
from pathlib import Path
from threading import Event, Lock, Timer
from typing import Protocol
from uuid import UUID, uuid4

from nightdokk.app.containers_in_use import ContainersInUse
from nightdokk.app.egress import manifest_names
from nightdokk.app.session_host import SessionStorage, Spawn
from nightdokk.core.egress import egress_policy
from nightdokk.core.ports import ClockPort, ContainerSpec, ExecutionNodePort, VcsPort
from nightdokk.features.local_checks.models import NIGHTDOKK_CHECKS, CheckSet, PendingCheck, verdict
from nightdokk.features.local_checks.ports import CheckRepositoryPort

_logger = logging.getLogger(__name__)

LOG_LINES = 5000
RETRY_AFTER = timedelta(minutes=10)


class CheckHost(Protocol):
    @property
    def execution(self) -> ExecutionNodePort: ...

    @property
    def vcs(self) -> VcsPort: ...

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
class _Finished:
    output: tuple[str, ...]
    exit_code: int | None
    timed_out: bool


def check_log(artifacts: Path, run_id: UUID, commit: str) -> Path:
    return artifacts / "checks" / str(run_id) / f"{commit}.log"


def read_check_log(artifacts: Path, run_id: UUID, commit: str) -> str | None:
    try:
        return check_log(artifacts, run_id, commit).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None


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
        self._retry_at: dict[tuple[UUID, str], datetime] = {}

    def tick(self) -> None:
        with self._lock:
            if self._busy:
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

    def _run(self, pending: PendingCheck) -> bool:
        root = self._host.storage.workspaces / "checks"
        root.mkdir(exist_ok=True)
        for leftover in root.iterdir():
            shutil.rmtree(leftover)
        check_id = uuid4()
        folder = root / str(check_id)
        try:
            workspace, artifacts = folder / "workspace", folder / "artifacts"
            self._host.vcs.clone_commit(pending.repository, pending.commit, workspace)
            artifacts.mkdir()
            egress = egress_policy(frozenset(), None, manifest_names(pending.repository))
            spec = ContainerSpec(
                check_id,
                self._settings.node_id,
                self._settings.image,
                workspace,
                artifacts,
                ("/bin/sh", "-c", self._settings.checks.script()),
                provider=None,
                egress=egress,
            )
            with self._host.in_use.using(check_id):
                finished = self._container(spec)
        finally:
            if folder.exists():
                shutil.rmtree(folder)
        passed = verdict(finished.exit_code, timed_out=finished.timed_out)
        self._write_log(pending, finished, passed)
        if passed is None:
            raise RuntimeError(
                f"The checks stopped with exit code {finished.exit_code}, so they have no verdict"
            )
        return passed

    def _container(self, spec: ContainerSpec) -> _Finished:
        execution = self._host.execution
        with self._starts.starting():
            container = execution.start_container(spec)
        timed_out = Event()

        def stop() -> None:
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
            self._stop(container)
            execution.remove_container(container)
        return _Finished(tuple(output), exit_code, timed_out.is_set())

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
        path = check_log(self._host.storage.artifacts, pending.run_id, pending.commit)
        path.parent.mkdir(parents=True, exist_ok=True)
        lines = (f"Checks of commit {pending.commit}", *finished.output, summary)
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
