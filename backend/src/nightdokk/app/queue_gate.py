from collections.abc import Callable
from functools import partial
from pathlib import Path
from uuid import UUID

from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.sign_ins import SignIns
from nightdokk.core.models import DiskFullError
from nightdokk.core.orchestrator import OrchestratorSpec
from nightdokk.core.queue_holds import QueueHold, limit_hold


def first_provider(spec: OrchestratorSpec) -> str:
    return spec.steps[0].provider or spec.defaults.provider or ""


class QueueGate:
    def __init__(
        self,
        host: SessionHost,
        repositories: SessionRepositories,
        sign_ins: SignIns,
        image: str,
    ) -> None:
        self._execution = host.execution
        self._clock = host.clock
        self._storage = host.storage
        self._sessions = repositories.sessions
        self._limits = repositories.limits
        self.sign_ins = sign_ins
        self._image = image

    def limits_now(self) -> Callable[[str], QueueHold | None]:
        running = self._sessions.list_running_sessions()
        return partial(
            limit_hold,
            windows=self._limits.list_limits(),
            sessions=(*running, *self._sessions.list_resumable_sessions()),
            now=self._clock.now(),
        )

    def providers_to_continue(self) -> set[str]:
        now = self._clock.now()
        return {
            session.provider
            for session in self._sessions.list_resumable_sessions()
            if session.paused_limit is not None and session.paused_limit.resume_at <= now
        }

    def _disk_hold(self, root: Path) -> QueueHold | None:
        try:
            self._execution.check_disk_space_bytes(root)
        except DiskFullError as exc:
            return QueueHold(kind="disk_full", message=str(exc))
        except OSError as exc:
            message = f"The free disk space could not be checked: {exc}"
            return QueueHold(kind="disk_unchecked", message=message)
        return None

    def computer_holds(self) -> tuple[QueueHold, ...]:
        on_disk: dict[str, QueueHold] = {}
        for root in (self._storage.workspaces, self._storage.artifacts):
            if (hold := self._disk_hold(root)) is not None:
                on_disk.setdefault(hold.kind, hold)
        holds = list(on_disk.values())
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
        self._continue_first = gate.providers_to_continue()
        self._computer: tuple[QueueHold, ...] | None = None

    def is_held(self, spec: OrchestratorSpec, session_id: UUID | None = None) -> bool:
        provider = first_provider(spec)
        limit = self._limit_of(provider)
        if self._computer is None:
            self._computer = self._gate.computer_holds()
        found = self._computer if limit is None else (*self._computer, limit)
        may_claim = None if found or provider in self._continue_first else session_id
        if (signed_out := self._gate.sign_ins.queue_hold(provider, may_claim)) is not None:
            found = (*found, signed_out)
        if not found:
            self._computer = None
        self.holds.extend(found)
        return bool(found)
