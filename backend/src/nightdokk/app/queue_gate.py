from datetime import datetime

from nightdokk.app.session_host import SessionHost
from nightdokk.core.orchestrator import OrchestratorSpec
from nightdokk.core.ports import LimitRepositoryPort, SessionRepositoryPort
from nightdokk.core.queue_holds import QueueHold, limit_hold
from nightdokk.core.state_machine import SessionState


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

    def provider_holds(self, provider: str) -> tuple[QueueHold, ...]:
        resets = self._resets_of_sessions(provider)
        hold = limit_hold(provider, self._limits.list_limits(), resets, self._clock.now())
        return () if hold is None else (hold,)

    def computer_holds(self) -> tuple[QueueHold, ...]:
        holds: list[QueueHold] = []
        try:
            for root in (self._storage.workspaces, self._storage.artifacts):
                self._execution.check_disk_space_bytes(root)
        except OSError as exc:
            holds.append(QueueHold(kind="disk_full", message=str(exc)))
        if not self._execution.has_image(self._image):
            message = f"The session image {self._image} is missing. Build it: npm run image:build"
            holds.append(QueueHold(kind="image_missing", message=message))
        return tuple(holds)

    def _resets_of_sessions(self, provider: str) -> list[datetime]:
        running = self._sessions.list_sessions(state=SessionState.RUNNING)
        return [
            session.recovery.limit_reset
            for session in (*running, *self._sessions.list_resumable_sessions())
            if session.provider == provider and session.recovery.limit_reset is not None
        ]


class QueueRound:
    def __init__(self, gate: QueueGate) -> None:
        self.holds: list[QueueHold] = []
        self._gate = gate
        self._computer: tuple[QueueHold, ...] | None = None

    def is_held(self, spec: OrchestratorSpec) -> bool:
        provider = spec.steps[0].provider or spec.defaults.provider or ""
        found = self._gate.provider_holds(provider)
        if self._computer is None or not (found or self._computer):
            self._computer = self._gate.computer_holds()
        self.holds.extend((*self._computer, *found))
        return bool(self._computer or found)
