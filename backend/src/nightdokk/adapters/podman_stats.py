from functools import partial
from pathlib import Path
from uuid import UUID

from pydantic import BaseModel, TypeAdapter

from nightdokk.adapters.podman import INSTANCE_LABEL, SESSION_LABEL, PodmanLimits
from nightdokk.adapters.podman_commands import PodmanCommands, run_within
from nightdokk.core.container_load import ContainerCeiling, ContainerReading

MEASURE_SECONDS = 10
_FIELDS = "{{.ContainerID}}|{{.CPUNano}}|{{.SystemNano}}|{{.ContainerStats.MemUsage}}"


class _Running(BaseModel):
    Id: str
    Labels: dict[str, str]


_RUNNING = TypeAdapter(list[_Running])


class PodmanContainerLoad:
    def __init__(
        self,
        podman: Path,
        instance_id: UUID,
        limits: PodmanLimits,
        commands: PodmanCommands | None = None,
    ) -> None:
        self._binary = str(podman)
        self._instance_label = f"{INSTANCE_LABEL}={instance_id}"
        self._limits = limits
        self._commands = commands or PodmanCommands(run=partial(run_within, MEASURE_SECONDS))

    def ceiling(self) -> ContainerCeiling:
        return ContainerCeiling(self._limits.cpus, self._limits.memory_mb * 1024 * 1024)

    def read(self) -> list[ContainerReading]:
        sessions = self._running_sessions()
        if not sessions:
            return []
        arguments = ("stats", "--no-stream", "--format", _FIELDS, *sessions)
        readings: list[ContainerReading] = []
        for line in self._commands.run((self._binary, *arguments)).splitlines():
            container_id, cpu, taken, memory = line.split("|")
            if int(memory) and container_id in sessions:
                readings.append(
                    ContainerReading(
                        container_id, sessions[container_id], int(cpu), int(taken), int(memory)
                    )
                )
        return readings

    def _running_sessions(self) -> dict[str, UUID]:
        found = self._commands.run(
            (
                self._binary,
                "ps",
                "--filter",
                f"label={self._instance_label}",
                "--filter",
                "status=running",
                "--format",
                "json",
            )
        )
        return {
            container.Id: UUID(container.Labels[SESSION_LABEL])
            for container in _RUNNING.validate_json(found)
            if SESSION_LABEL in container.Labels
        }
