import logging
from collections.abc import Callable
from threading import Event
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

    def run(self, stopped: Event) -> None:
        while not stopped.wait(SAMPLE_SECONDS):
            self.sample()

    def sample(self) -> None:
        try:
            readings = self._read()
            loads = {reading.session_id: self._load(reading) for reading in readings}
            self._previous = {reading.container_id: reading for reading in readings}
            self._current = loads
            if loads:
                self._repository.raise_peaks(loads)
        except Exception:
            self._previous = {}
            self._current = {}
            if not self._failing:
                _logger.exception("The load of the containers could not be measured")
            self._failing = True
            return
        self._failing = False

    def of_run(self, run_id: UUID) -> RunResources | None:
        peaks = self._repository.run_peaks(run_id)
        if peaks is None:
            return None
        current = self._current
        return RunResources(
            ceiling=None if self._source is None else self._source.ceiling(),
            sessions=[
                SessionLoad(session_id, current.get(session_id), peak)
                for session_id, peak in peaks.items()
            ],
        )

    def _read(self) -> list[ContainerReading]:
        if self._source is None or not self._working():
            return []
        return self._source.read()

    def _load(self, reading: ContainerReading) -> ContainerLoad:
        before = self._previous.get(reading.container_id)
        cpu = None
        if before is not None and reading.taken_nanos > before.taken_nanos:
            used = reading.cpu_nanos - before.cpu_nanos
            cpu = max(0, used) / (reading.taken_nanos - before.taken_nanos)
        return ContainerLoad(cpu, reading.memory_bytes)
