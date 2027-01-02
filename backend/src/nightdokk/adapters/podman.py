import subprocess
from collections.abc import Generator, Iterator, Mapping
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryFile
from threading import Event
from uuid import UUID

from pydantic import BaseModel, TypeAdapter, ValidationError

from nightdokk.adapters.agent_files import AgentFilesPort, EmptyFolder
from nightdokk.adapters.agent_files.by_provider import AGENT_FILES
from nightdokk.adapters.disk_space import check_free_space
from nightdokk.adapters.podman_commands import (
    ANSWER_SECONDS,
    COMMAND_SECONDS,
    OnStop,
    PodmanCli,
    PodmanCommands,
    container_exists,
    image_exists,
    never_stopped,
    run_within,
)
from nightdokk.adapters.podman_egress import (
    EGRESS_LABEL,
    ISOLATION_OPTIONS,
    EgressNetworks,
    proxy_variables,
)
from nightdokk.core.models import BlockedHost, NetworkBlockedPayload
from nightdokk.core.ports import ContainerInfo, ContainerSpec
from nightdokk.core.provider_limits import LimitReading, LimitRequest

SESSION_LABEL = "nightdokk.session_id"
NODE_LABEL = "nightdokk.node_id"
ATTEMPT_LABEL = "nightdokk.attempt_id"
INSTANCE_LABEL = "nightdokk.instance_id"
PROXY_STOP_SECONDS = 5
MIN_SESSION_MEMORY_MB = 512
_ANSWER_TO_LIMITS_SECONDS = 30
_AS_AGENT = "--userns=keep-id:uid=1000,gid=1000"

CONTAINER_ENVIRONMENT = frozenset(
    {"HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "DISPLAY"}
)
_LIVE_STATES = frozenset({"running", "paused", "stopping"})
_UNSTARTED_STATES = frozenset({"configured", "created", "initialized"})
_COMMANDS = PodmanCommands()


class _State(BaseModel):
    Status: str
    Running: bool
    ExitCode: int


class _Config(BaseModel):
    Labels: dict[str, str]


class _Inspection(BaseModel):
    Id: str
    State: _State
    Config: _Config


_START_WITH_XVFB = (
    "Xvfb :99 -screen 0 1280x720x24 & i=0; "
    "while [ ! -S /tmp/.X11-unix/X99 ]; do i=$((i + 1)); "
    'if [ "$i" -gt 100 ]; then echo "Xvfb did not start within 10 seconds" >&2; exit 1; fi; '
    'sleep 0.1; done; exec "$@"'
)


_ONLY_BUILT_HERE = "localhost/"


def image_is_old(podman: Path, image: str, label: str) -> bool:
    labels = '{{range $name, $value := .Labels}}{{$name}}={{$value}}{{"\\n"}}{{end}}'
    found = image_exists(str(podman), image)
    if not found:
        return found is False
    try:
        inspect = (str(podman), "image", "inspect", "--format", labels, image)
        return label not in run_within(ANSWER_SECONDS, inspect).splitlines()
    except (OSError, RuntimeError, subprocess.TimeoutExpired):
        return False


def container_environment(variables: Mapping[str, str]) -> tuple[str, ...]:
    refused = sorted(set(variables).difference(CONTAINER_ENVIRONMENT))
    if refused:
        raise ValueError(f"Not allowed in a session container's environment: {', '.join(refused)}")
    return tuple(part for item in variables.items() for part in ("--env", "=".join(item)))


class _Listed(BaseModel):
    Id: str = ""
    State: str = ""
    ExitCode: int = 0
    Labels: dict[str, str]

    @property
    def running(self) -> bool:
        return self.State in _LIVE_STATES

    @property
    def started(self) -> bool:
        return self.State not in _UNSTARTED_STATES

    @property
    def is_proxy(self) -> bool:
        return EGRESS_LABEL in self.Labels and SESSION_LABEL not in self.Labels


_Listings = TypeAdapter(list[_Listed])


class _Summary(BaseModel):
    refused: list[BlockedHost]
    more_hosts: int


def _summary(network: str, last_line: str) -> NetworkBlockedPayload | None:
    try:
        summary = _Summary.model_validate_json(last_line)
    except ValidationError as exc:
        raise RuntimeError(f"The network proxy {network} left no summary: {last_line}") from exc
    if not summary.refused:
        return None
    return NetworkBlockedPayload(hosts=tuple(summary.refused), more_hosts=summary.more_hosts)


def _locked_paths(spec: ContainerSpec, directory: Path, *, relabel: bool) -> tuple[str, ...]:
    options: list[str] = []
    files = _agent_files(spec.provider)
    for index, locked in enumerate(files.locked_paths() if files is not None else ()):
        source = directory / f"{index}-{locked.path.name}"
        if isinstance(locked, EmptyFolder):
            source.mkdir(parents=True)
        else:
            directory.mkdir(parents=True, exist_ok=True)
            source.write_text(locked.content, encoding="utf-8")
        mount = f"type=bind,src={source},dst={locked.path},ro"
        options.extend(("--mount", f"{mount},relabel=private" if relabel else mount))
    return tuple(options)


@dataclass(frozen=True)
class PodmanLimits:
    min_free_bytes: int = 5_000_000_000
    pids_limit: int = 4096
    cpus: int = 2
    memory_mb: int = 4096

    def __post_init__(self) -> None:
        if self.cpus < 1:
            raise ValueError(f"A session needs at least 1 CPU, got {self.cpus}")
        if self.memory_mb < MIN_SESSION_MEMORY_MB:
            raise ValueError(
                f"A session needs at least {MIN_SESSION_MEMORY_MB} MB of memory, "
                f"got {self.memory_mb}"
            )

    def run_options(self) -> tuple[str, ...]:
        memory = f"{self.memory_mb}m"
        return (
            "--pids-limit",
            str(self.pids_limit),
            "--cpus",
            str(self.cpus),
            "--memory",
            memory,
            "--memory-swap",
            memory,
        )

    def tmpfs_options(self) -> tuple[str, ...]:
        mounts = (
            f"dst=/home/agent,tmpfs-size={min(2048, self.memory_mb // 2)}m,U=true",
            f"dst=/tmp,tmpfs-size={min(1024, self.memory_mb // 4)}m,tmpfs-mode=1777",
            f"dst=/dev/shm,tmpfs-size={min(256, self.memory_mb // 16)}m,tmpfs-mode=1777,noexec",
            f"dst=/var/tmp,tmpfs-size={min(64, self.memory_mb // 16)}m,tmpfs-mode=1777,noexec",
        )
        return tuple(
            option for mount in mounts for option in ("--mount", f"type=tmpfs,{mount},nosuid,nodev")
        )


_ASKING_LIMITS = PodmanLimits(pids_limit=256, cpus=1, memory_mb=1024)


def _agent_files(provider: str | None) -> AgentFilesPort | None:
    return None if provider is None else AGENT_FILES.get(provider)


def _state_mount(provider: str | None) -> tuple[str, ...]:
    files = _agent_files(provider)
    if files is None:
        return ()
    return ("--mount", f"type=volume,src={files.state.name},dst={files.state.folder}")


@dataclass(frozen=True)
class LimitConversation:
    provider: str
    image: str
    hosts: frozenset[str]
    command: tuple[str, ...]
    input_lines: tuple[str, ...]


def _attempt(labels: Mapping[str, str]) -> UUID | None:
    return UUID(labels[ATTEMPT_LABEL]) if ATTEMPT_LABEL in labels else None


class LocalPodmanNode:
    def __init__(
        self,
        binary: Path,
        instance_id: UUID,
        *,
        limits: PodmanLimits = PodmanLimits(),
        commands: PodmanCommands = _COMMANDS,
    ) -> None:
        self._binary = str(binary)
        self._cli = PodmanCli(self._binary, commands)
        self._instance_label = f"{INSTANCE_LABEL}={instance_id}"
        self._limits = limits
        self._commands = commands
        self._egress = EgressNetworks(self._cli, self._instance_label)

    def workspace_problem(self, provider: str, workspace: Path) -> str | None:
        files = _agent_files(provider)
        return None if files is None else files.workspace_problem(workspace)

    def start_container(self, spec: ContainerSpec) -> str:
        with self._launch(spec) as arguments:
            return self._cli.start(*arguments, may_start=spec.may_start)

    def create_container(self, spec: ContainerSpec, attempt: UUID) -> str:
        with self._launch(spec, "--label", f"{ATTEMPT_LABEL}={attempt}") as arguments:
            return self._cli.create(*arguments)

    def start_created_container(self, container_id: str) -> None:
        self._cli.start_created(container_id)

    def has_container(self, container_id: str) -> bool | None:
        return container_exists(self._binary, container_id)

    @contextmanager
    def _launch(self, spec: ContainerSpec, *more_labels: str) -> Generator[tuple[str, ...]]:
        self.check_disk_space_bytes(spec.workspace)
        self.check_disk_space_bytes(spec.artifacts)
        workspace = spec.workspace.resolve(strict=True)
        artifacts = spec.artifacts.resolve(strict=True)
        command = spec.command
        if spec.needs_graphics:
            command = (
                "/bin/sh",
                "-ec",
                _START_WITH_XVFB,
                "--",
                *command,
            )
        with self._egress.launch(spec.image, spec.egress.hosts) as (network, proxy):
            graphics = {"DISPLAY": ":99"} if spec.needs_graphics else {}
            yield (
                _AS_AGENT,
                *ISOLATION_OPTIONS,
                *self._limits.tmpfs_options(),
                *self._limits.run_options(),
                "--network",
                network,
                *container_environment({**proxy_variables(proxy), **graphics}),
                "--workdir",
                "/workspace",
                "--label",
                f"{SESSION_LABEL}={spec.session_id}",
                "--label",
                f"{NODE_LABEL}={spec.node_id}",
                "--label",
                self._instance_label,
                "--label",
                f"{EGRESS_LABEL}={network}",
                *more_labels,
                *self._mounts(spec, workspace, artifacts),
                *_locked_paths(
                    spec,
                    workspace.parent / "launch-files" / network,
                    relabel=self._commands.selinux,
                ),
                "--",
                spec.image,
                *command,
            )

    @contextmanager
    def ask_about_limits(
        self, request: LimitConversation, on_stop: OnStop = never_stopped
    ) -> Generator[Generator[str]]:
        typed = request.input_lines
        stopped = Event()
        on_stop(stopped.set)
        with self._egress.launch(request.image, request.hosts, lambda: not stopped.is_set()) as (
            network,
            proxy,
        ):
            lines = self._cli.converse(
                _ANSWER_TO_LIMITS_SECONDS,
                typed,
                on_stop,
                "run",
                "--rm",
                *(("--interactive",) if typed else ()),
                "--pull=never",
                _AS_AGENT,
                *ISOLATION_OPTIONS,
                *_ASKING_LIMITS.tmpfs_options(),
                *_ASKING_LIMITS.run_options(),
                "--network",
                network,
                *container_environment(proxy_variables(proxy)),
                "--workdir",
                "/home/agent",
                "--label",
                self._instance_label,
                "--label",
                f"{EGRESS_LABEL}={network}",
                *_state_mount(request.provider),
                "--",
                request.image,
                *request.command,
            )
            with closing(lines):
                yield lines
        self._egress.remove(network)

    def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]:
        question = request.question
        conversation = LimitConversation(
            request.provider, request.image, request.hosts, question.command, question.input_lines
        )
        with self.ask_about_limits(conversation) as lines:
            answers = map(question.read_answer, lines)
            found = next((answer for answer in answers if answer is not None), None)
            if found is None:
                raise RuntimeError(f"{request.provider} ended without naming its usage limits")
        return found

    def _mounts(self, spec: ContainerSpec, workspace: Path, artifacts: Path) -> tuple[str, ...]:
        suffix = ":Z" if self._commands.selinux else ""
        return (
            "--volume",
            f"{workspace}:/workspace{suffix}",
            "--volume",
            f"{artifacts}:/artifacts{suffix}",
            *_state_mount(spec.provider),
        )

    def _egress_network(self, container_id: str) -> str | None:
        found = self._cli.invoke(
            "ps", "--all", "--filter", f"id={container_id}", "--format", "json"
        )
        return next((c.Labels.get(EGRESS_LABEL) for c in _Listings.validate_json(found)), None)

    def remove_abandoned_networks(self) -> None:
        label = f"label={self._instance_label}"
        networks = set(self._cli.invoke("network", "ls", "--quiet", "--filter", label).split())
        networks |= {found.Labels[EGRESS_LABEL] for found in self._listed() if found.is_proxy}
        networks -= self._egress.launching
        if networks:
            networks -= {
                found.Labels.get(EGRESS_LABEL) for found in self._listed() if not found.is_proxy
            }
        failures: list[Exception] = []
        for network in networks:
            try:
                self._egress.remove(network)
            except (RuntimeError, OSError) as exc:
                failures.append(exc)
        if failures:
            raise ExceptionGroup("Not every abandoned network is removed", failures)

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None:
        network = self._egress_network(container_id)
        if network is None:
            return None
        self._cli.invoke("stop", "--ignore", "--time", str(PROXY_STOP_SECONDS), "--", network)
        return _summary(network, self._cli.invoke("logs", "--tail", "1", "--", network).strip())

    def stop_container(self, container_id: str) -> None:
        self._cli.invoke("stop", "--ignore", "--", container_id)

    def remove_container(self, container_id: str) -> None:
        network = self._egress_network(container_id)
        self._cli.invoke("rm", "--ignore", "--", container_id)
        if network is not None:
            self._egress.remove(network)

    def discard_container(self, container_id: str) -> None:
        network = self._egress_network(container_id)
        if network is not None:
            self._egress.remove(network)
        self._cli.invoke("rm", "--force", "--time", "0", "--ignore", "--", container_id)

    def inspect_container(self, container_id: str) -> ContainerInfo:
        raw = self._cli.invoke("container", "inspect", "--format", "{{json .}}", "--", container_id)
        inspected = _Inspection.model_validate_json(raw, strict=True)
        return ContainerInfo(
            id=inspected.Id,
            session_id=UUID(inspected.Config.Labels[SESSION_LABEL]),
            node_id=UUID(inspected.Config.Labels[NODE_LABEL]),
            running=inspected.State.Running,
            exit_code=None if inspected.State.Running else inspected.State.ExitCode,
            started=inspected.State.Status not in _UNSTARTED_STATES,
            attempt=_attempt(inspected.Config.Labels),
        )

    def is_available(self) -> bool:
        return self._commands.answers((self._binary, "ps", "--quiet", "--last", "1"))

    def has_image(self, image: str) -> bool | None:
        if not image.startswith(_ONLY_BUILT_HERE):
            return True
        return image_exists(self._binary, image)

    def _listed(self) -> list[_Listed]:
        label = f"label={self._instance_label}"
        return _Listings.validate_json(
            self._cli.invoke("ps", "--all", "--filter", label, "--format", "json")
        )

    def list_managed_containers(self) -> list[ContainerInfo]:
        listed = self._listed()
        proxies = {
            container.Labels.get(EGRESS_LABEL)
            for container in listed
            if container.running and container.is_proxy
        }
        return [
            ContainerInfo(
                id=container.Id,
                session_id=UUID(container.Labels[SESSION_LABEL]),
                node_id=UUID(container.Labels[NODE_LABEL]),
                running=container.running,
                exit_code=None if container.running else container.ExitCode,
                network_open=container.Labels.get(EGRESS_LABEL, "") in proxies,
                started=container.started,
                attempt=_attempt(container.Labels),
            )
            for container in listed
            if SESSION_LABEL in container.Labels
        ]

    def stream_logs(self, container_id: str) -> Iterator[str]:
        return self._commands.follow((self._binary, "logs", "--follow", "--", container_id), None)

    def read_ended_log(self, container_id: str, max_bytes: int) -> Iterator[str]:
        command = (self._binary, "logs", "--", container_id)
        with TemporaryFile() as whole_log:
            size = 0
            for piece in self._commands.read(command, COMMAND_SECONDS):
                encoded = piece.encode()
                if size <= max_bytes:
                    whole_log.write(encoded[: max_bytes + 1 - size])
                size += len(encoded)
            whole_log.seek(0)
            for copied in whole_log:
                yield copied.decode(errors="replace")

    def check_disk_space_bytes(self, path: Path) -> int:
        return check_free_space(path, self._limits.min_free_bytes)
