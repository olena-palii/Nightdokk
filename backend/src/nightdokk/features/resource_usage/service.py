import logging
from collections.abc import Callable
from threading import Event, Lock
from time import monotonic
from uuid import UUID

from nightdokk.core.container_load import ContainerLoadPort, ContainerReading
from nightdokk.features.resource_usage.models import ContainerLoad, RunResources, SessionLoad
from nightdokk.features.resource_usage.ports import ResourceUsageRepositoryPort

SAMPLE_SECONDS = 10
_logger = logging.getLogger(__name__)


class ResourceUsage:
    def __init__(
        self,
        repository: ResourceUsageRepositoryPort,
        source: ContainerLoadPort | None,
        working: Callable[[], bool],
    ) -> None:
        self._repository = repository
        self._source = source
        self._working = working
        self._previous: dict[str, ContainerReading] = {}
        self._current: dict[UUID, ContainerLoad] = {}
        self._failing = False
        self._saved = Lock()

    def run(self, stopped: Event, now: Callable[[], float] = monotonic) -> None:
        due = now() + SAMPLE_SECONDS
        while not stopped.wait(max(0.0, due - now())):
            self.sample()
            due += SAMPLE_SECONDS
            while due <= now():
                due += SAMPLE_SECONDS

    def sample(self) -> None:
        try:
            readings = self._read()
            if readings is None:
                self._previous = {}
                self._current = {}
                return
            loads = {reading.session_id: self._load(reading) for reading in readings}
            self._previous = {reading.container_id: reading for reading in readings}
            with self._saved:
                if loads:
                    self._repository.raise_peaks(loads)
                self._current = loads
        except Exception:
            self._previous = {}
            self._current = {}
            if not self._failing:
                _logger.exception("The load of the containers could not be measured")
            self._failing = True
            return
        self._failing = False

    def of_run(self, run_id: UUID) -> RunResources | None:
        with self._saved:
            peaks = self._repository.run_peaks(run_id)
            current = self._current
        if peaks is None:
            return None
        return RunResources(
            ceiling=None if self._source is None else self._source.ceiling(),
            sessions=[
                SessionLoad(session_id, current.get(session_id), peak)
                for session_id, peak in peaks.items()
            ],
        )

    def _read(self) -> list[ContainerReading] | None:
        if self._source is None or not self._working():
            return None
        return self._source.read()

    def _load(self, reading: ContainerReading) -> ContainerLoad:
        before = self._previous.get(reading.container_id)
        cpu = None
        if before is not None and reading.taken_nanos > before.taken_nanos:
            used = reading.cpu_nanos - before.cpu_nanos
            cpu = max(0, used) / (reading.taken_nanos - before.taken_nanos)
        return ContainerLoad(cpu, reading.memory_bytes)
