from collections.abc import Collection, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

from nightdokk.core.connection import ConnectionLostEvent, ReconnectingEvent, StartRefusedError
from nightdokk.core.models import DiskFullError, NetworkBlockedPayload, StopKind
from nightdokk.core.ports import (
    CompletedEvent,
    ContainerInfo,
    ContainerSpec,
    ConversationLostEvent,
    ErrorEvent,
    LockedPath,
    ProviderEvent,
    RateLimitEvent,
    RetryEvent,
    SessionIdEvent,
    StopEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
    WaitingInputEvent,
    WarningEvent,
)
from nightdokk.core.provider_limits import LimitQuestion, LimitReading, LimitRequest

NOW = datetime(2026, 12, 11, tzinfo=UTC)


_SIGNALS: dict[str, ProviderEvent] = {
    "tool": ToolCallEvent("bash", running=True),
    "tool done": ToolResultEvent(1),
    "signed out": StopEvent(StopKind.SIGN_IN, "Failed to authenticate"),
    "overspent": StopEvent(StopKind.COST_LIMIT, "Budget used"),
    "flaky": RetryEvent("transient", "Overloaded"),
    "turns": RetryEvent("turn_limit", "Too many turns"),
    "unknown reset": RateLimitEvent(None),
    "overloaded": RateLimitEvent(None, overloaded=True),
    "week used up": RateLimitEvent(NOW + timedelta(days=2), "7d"),
    "model used up": RateLimitEvent(NOW + timedelta(days=2)),
    "lost": ConnectionLostEvent("Could not connect"),
    "reconnecting": ReconnectingEvent("Reconnecting"),
    "forgotten": ConversationLostEvent("No such conversation"),
    "broken": ErrorEvent("Something went wrong"),
}


class FakeClock:
    offset = timedelta()
    asleep = timedelta()

    def now(self) -> datetime:
        return NOW + self.offset

    def sleep(self, duration: timedelta) -> None:
        self.offset += duration
        self.asleep += duration

    def awake_seconds(self) -> float:
        return (self.offset - self.asleep).total_seconds()


class FakeConnection:
    def __init__(self) -> None:
        self.up = True
        self.asked: list[str] = []

    def reaches(self, host: str) -> bool:
        self.asked.append(host)
        return self.up


class FakeConnections:
    def __init__(self) -> None:
        self.steady, self.down = True, False
        self.broke_at: datetime | None = None
        self.checked: set[str] = set()
        self.looked: list[str] = []
        self.started: list[str] = []
        self.checking = False

    def check(self, names: Collection[str]) -> None:
        self.checked.update(names)

    def holds(self, name: str) -> bool:
        return self.steady and not self.down

    def note_start(self, name: str) -> None:
        self.started.append(name)

    def check_now(self, name: str) -> bool:
        if not self.checking:
            self.looked.append(name)
        return not self.checking

    def broke_since(self, name: str, moment: datetime) -> bool:
        return self.broke_at is not None and self.broke_at >= moment


_CHECK = "check-"


class FakeExecutionNode:
    def __init__(self) -> None:
        self.checks: list[ContainerSpec] = []
        self.check_lines: list[str] = []
        self.check_exit_code: int | None = None
        self.checks_removed: list[str] = []
        self.lines: list[str] = []
        self.launched: list[ContainerSpec] = []
        self.stopped: list[str] = []
        self.removed: list[str] = []
        self.discarded: list[str] = []
        self.unstarted: set[str] = set()
        self.released: list[str] = []
        self.networks_swept = 0
        self.blocked: NetworkBlockedPayload | None = None
        self.disk_full = False
        self.available = True
        self.image_missing = False
        self.running: bool | None = None
        self.exited: set[str] = set()
        self.interrupt = False

    def is_available(self) -> bool:
        return self.available

    def has_image(self, image: str) -> bool:
        return not self.image_missing

    def _require_podman(self) -> None:
        if not self.available:
            raise RuntimeError("Cannot connect to Podman")

    def start_container(self, spec: ContainerSpec) -> str:
        self._require_podman()
        if spec.provider is None:
            self.checks.append(spec)
            return f"{_CHECK}{len(self.checks)}"
        if not spec.may_start():
            raise StartRefusedError
        self.launched.append(spec)
        return str(len(self.launched))

    def stop_container(self, container_id: str) -> None:
        self._require_podman()
        if not container_id.startswith(_CHECK):
            self.stopped.append(container_id)

    def remove_container(self, container_id: str) -> None:
        if container_id.startswith(_CHECK):
            self.checks_removed.append(container_id)
        else:
            self.removed.append(container_id)

    def discard_container(self, container_id: str) -> None:
        self._require_podman()
        self.discarded.append(container_id)

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None:
        self.released.append(container_id)
        return self.blocked

    def remove_abandoned_networks(self) -> None:
        self._require_podman()
        self.networks_swept += 1

    def inspect_container(self, container_id: str) -> ContainerInfo:
        self._require_podman()
        if container_id.startswith(_CHECK):
            check = self.checks[int(container_id.removeprefix(_CHECK)) - 1]
            code = self.check_exit_code
            return ContainerInfo(container_id, check.session_id, check.node_id, code is None, code)
        spec = self.launched[int(container_id) - 1]
        return ContainerInfo(
            container_id,
            spec.session_id,
            spec.node_id,
            bool(self.running),
            None if self.running else 0,
        )

    def list_managed_containers(self) -> list[ContainerInfo]:
        self._require_podman()
        return [
            self._listed(str(number), spec)
            for number, spec in enumerate(self.launched, 1)
            if str(number) not in (*self.removed, *self.discarded)
        ]

    def _listed(self, container_id: str, spec: ContainerSpec) -> ContainerInfo:
        if container_id in self.unstarted:
            return ContainerInfo(
                container_id, spec.session_id, spec.node_id, False, 0, started=False
            )
        exited = container_id in self.exited if self.running is None else not self.running
        running = not exited and container_id not in self.stopped
        return ContainerInfo(
            container_id,
            spec.session_id,
            spec.node_id,
            running,
            None if running else 0,
            network_open=container_id not in self.released,
        )

    def stream_logs(self, container_id: str) -> Iterator[str]:
        self._require_podman()
        lines = self.check_lines if container_id.startswith(_CHECK) else self.lines
        yield from lines
        if self.interrupt:
            raise ConnectionError("log connection interrupted")
        self.exited.add(container_id)

    def read_ended_log(self, container_id: str, max_bytes: int) -> Iterator[str]:
        yield from list(self.stream_logs(container_id))

    def check_disk_space_bytes(self, path: Path) -> int:
        if self.disk_full:
            raise DiskFullError("disk full")
        return 10**10


LIMIT_QUESTION = LimitQuestion(("limits",), ("?",), lambda _: None)


class FakeLimitAsker:
    def __init__(self, *readings: LimitReading) -> None:
        self.readings = readings
        self.asked: list[LimitRequest] = []

    def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]:
        self.asked.append(request)
        return self.readings


class FakeProvider:
    api_hosts = frozenset({"api.provider.test"})
    ai_host = "api.provider.test"

    def build_command(
        self, prompt: str, resume_session_id: str | None, mode: str
    ) -> tuple[str, ...]:
        if resume_session_id is not None:
            return ("provider", "--resume", resume_session_id, prompt)
        return ("provider", prompt)

    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]:
        if (signal := _SIGNALS.get(line.strip())) is not None:
            return (signal,)
        match line.strip():
            case "id":
                return (SessionIdEvent("provider-id"),)
            case "wait":
                return (WaitingInputEvent("Which file?"),)
            case "quota":
                return (RateLimitEvent(NOW + timedelta(minutes=5), "5h"),)
            case "progress":
                return (ToolCallEvent("read"), TokenUsageEvent(None, TokenCounts(5, 3), "progress"))
            case "done":
                return (TokenUsageEvent(None, TokenCounts(2, 1), "done"), CompletedEvent())
            case text if text.startswith("new "):
                return (WarningEvent(text.split()[1]),)
            case _:
                return ()

    def limit_question(self) -> LimitQuestion | None:
        return None

    def locked_paths(self) -> tuple[LockedPath, ...]:
        return ()

    def workspace_problem(self, workspace: Path) -> str | None:
        return None
