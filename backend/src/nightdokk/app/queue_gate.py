from nightdokk.app.session_host import SessionHost
from nightdokk.core.ports import LimitRepositoryPort
from nightdokk.core.queue_holds import (
    QueueEvidencePort,
    QueueHold,
    limit_hold,
    sign_in_hold,
)


class QueueGate:
    def __init__(
        self,
        host: SessionHost,
        limits: LimitRepositoryPort,
        evidence: QueueEvidencePort,
        image: str,
    ) -> None:
        self._execution = host.execution
        self._clock = host.clock
        self._storage = host.storage
        self._limits = limits
        self._evidence = evidence
        self._image = image

    def hold(self, provider: str) -> QueueHold | None:
        return self._provider_hold(provider) or self._computer_hold()

    def _provider_hold(self, provider: str) -> QueueHold | None:
        now = self._clock.now()
        evidence = self._evidence.of_provider(provider)
        limit = limit_hold(provider, self._limits.list_limits(), evidence, now)
        return limit or sign_in_hold(provider, evidence, now)

    def _computer_hold(self) -> QueueHold | None:
        try:
            for root in (self._storage.workspaces, self._storage.artifacts):
                self._execution.check_disk_space_bytes(root)
        except OSError as exc:
            return QueueHold(kind="disk_full", message=str(exc))
        if not self._execution.has_image(self._image):
            message = f"The session image {self._image} is missing. Build it: npm run image:build"
            return QueueHold(kind="image_missing", message=message)
        return None
