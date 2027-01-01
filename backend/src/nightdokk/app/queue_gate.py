from collections.abc import Callable
from functools import partial

from nightdokk.app.session_host import SessionHost
from nightdokk.core.models import DiskFullError
from nightdokk.core.orchestrator import OrchestratorSpec
from nightdokk.core.ports import LimitRepositoryPort, SessionRepositoryPort
from nightdokk.core.queue_holds import QueueHold, limit_hold


class QueueGate:
    def __init__(
        self,
        host: SessionHost,
        sessions: SessionRepositoryPort,
        limits: LimitRepositoryPort,
        image: str,
    ) -> None:
        self._execution = host.execution
        self._clock = host.clock
        self._storage = host.storage
        self._sessions = sessions
        self._limits = limits
        self._image = image

    def limits_now(self) -> Callable[[str], QueueHold | None]:
        running = self._sessions.list_running_sessions()
        return partial(
            limit_hold,
            windows=self._limits.list_limits(),
            sessions=(*running, *self._sessions.list_resumable_sessions()),
            now=self._clock.now(),
        )

    def computer_holds(self) -> tuple[QueueHold, ...]:
        holds: list[QueueHold] = []
        try:
            for root in (self._storage.workspaces, self._storage.artifacts):
                self._execution.check_disk_space_bytes(root)
        except DiskFullError as exc:
            holds.append(QueueHold(kind="disk_full", message=str(exc)))
        except OSError as exc:
            message = f"The free disk space could not be checked: {exc}"
            holds.append(QueueHold(kind="disk_unchecked", message=message))
        has_image = self._execution.has_image(self._image)
        if has_image is None:
            message = f"Podman could not check whether the session image {self._image} exists"
            holds.append(QueueHold(kind="image_unchecked", message=message))
        elif not has_image:
            message = f"The session image {self._image} is missing. Build it: npm run image:build"
            holds.append(QueueHold(kind="image_missing", message=message))
        return tuple(holds)


class QueueRound:
    def __init__(self, gate: QueueGate) -> None:
        self.holds: list[QueueHold] = []
        self._gate = gate
        self._limit_of = gate.limits_now()
        self._computer: tuple[QueueHold, ...] | None = None

    def is_held(self, spec: OrchestratorSpec) -> bool:
        provider = spec.steps[0].provider or spec.defaults.provider or ""
        limit = self._limit_of(provider)
        if self._computer is None or not (limit or self._computer):
            self._computer = self._gate.computer_holds()
        found = self._computer if limit is None else (*self._computer, limit)
        self.holds.extend(found)
        return bool(found)
