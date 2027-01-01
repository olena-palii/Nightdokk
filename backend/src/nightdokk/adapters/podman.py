import inspect
import json
import shutil
import subprocess
from collections.abc import Callable, Generator, Iterator, Mapping
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryFile
from uuid import UUID, uuid4

from pydantic import BaseModel, TypeAdapter, ValidationError

from nightdokk.adapters import egress_proxy
from nightdokk.adapters.podman_commands import (
    ANSWER_SECONDS,
    COMMAND_SECONDS,
    PodmanCommands,
    image_exists,
    run_within,
)
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.models import BlockedHost, DiskFullError, NetworkBlockedPayload
from nightdokk.core.ports import ContainerInfo, ContainerSpec, EmptyFolder, NodeTimeoutError

SESSION_LABEL = "nightdokk.session_id"
NODE_LABEL = "nightdokk.node_id"
INSTANCE_LABEL = "nightdokk.instance_id"
EGRESS_LABEL = "nightdokk.egress"
EGRESS_NETWORK = "podman"
PROXY_PORT = 3128
PROXY_START_SECONDS = 30
PROXY_STOP_SECONDS = 5
MIN_SESSION_MEMORY_MB = 512
_PROVIDER_STATE_MOUNTS: dict[str, tuple[str, str]] = {
    "claude": ("nightdokk-claude-state", "/home/agent/.claude"),
    "codex": ("nightdokk-codex-state", "/home/agent/.codex"),
    "antigravity": ("nightdokk-antigravity-state", "/home/agent/.gemini"),
}

_ISOLATION_OPTIONS = (
    "--cap-drop=ALL",
    "--security-opt",
    "no-new-privileges",
    "--read-only",
    "--read-only-tmpfs=false",
    "--http-proxy=false",
)
CONTAINER_ENVIRONMENT = frozenset(
    {"HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "DISPLAY"}
)
_PROXY_LIMITS = ("--pids-limit", "64", "--cpus", "1", "--memory", "128m", "--memory-swap", "128m")
_PROXY_SOURCE = inspect.getsource(egress_proxy)
_PROXY_READY = json.dumps({"listening": PROXY_PORT})
_NO_PROXY = "localhost,127.0.0.1,::1"
_CGROUP_CONTROLLERS = frozenset({"cpu", "memory", "pids"})
_LIVE_STATES = frozenset({"running", "paused", "stopping"})
_UNSTARTED_STATES = frozenset({"configured", "created", "initialized"})
_Controllers = TypeAdapter(list[str])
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


def _proxy_variables(address: str) -> dict[str, str]:
    url = f"http://{address}:{PROXY_PORT}"
    names = {"HTTPS_PROXY": url, "HTTP_PROXY": url, "NO_PROXY": _NO_PROXY}
    return {**names, **{name.lower(): value for name, value in names.items()}}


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


def _locked_paths(spec: ContainerSpec, directory: Path) -> tuple[str, ...]:
    options: list[str] = []
    for index, locked in enumerate(spec.locked):
        source = directory / f"{index}-{locked.path.name}"
        if isinstance(locked, EmptyFolder):
            source.mkdir(parents=True)
        else:
            directory.mkdir(parents=True, exist_ok=True)
            source.write_text(locked.content, encoding="utf-8")
        options.extend(("--mount", f"type=bind,src={source},dst={locked.path},ro"))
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
        self._instance_label = f"{INSTANCE_LABEL}={instance_id}"
        self._limits = limits
        self._commands = commands
        self._launching: set[str] = set()

    def _invoke(self, *arguments: str) -> str:
        return self._commands.run((self._binary, *arguments))

    def start_container(self, spec: ContainerSpec) -> str:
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
        network = f"nightdokk-egress-{uuid4()}"
        self._launching.add(network)
        try:
            proxy = self._start_proxy(network, spec)
            graphics = {"DISPLAY": ":99"} if spec.needs_graphics else {}
            return self._start(
                "--userns=keep-id:uid=1000,gid=1000",
                *_ISOLATION_OPTIONS,
                *self._limits.tmpfs_options(),
                *self._limits.run_options(),
                "--network",
                network,
                *container_environment({**_proxy_variables(proxy), **graphics}),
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
                *self._mounts(spec, workspace, artifacts),
                *_locked_paths(spec, workspace.parent / "launch-files" / network),
                "--",
                spec.image,
                *command,
                may_start=spec.may_start,
            )
        except BaseException as exc:
            try:
                self._remove_egress(network)
            except (RuntimeError, OSError) as cleanup:
                exc.add_note(f"Removing {network} failed too: {cleanup}")
            raise
        finally:
            self._launching.discard(network)

    def _mounts(self, spec: ContainerSpec, workspace: Path, artifacts: Path) -> tuple[str, ...]:
        provider_mount = (
            None if spec.provider is None else _PROVIDER_STATE_MOUNTS.get(spec.provider)
        )
        state_options = (
            ("--mount", f"type=volume,src={provider_mount[0]},dst={provider_mount[1]}")
            if provider_mount is not None
            else ()
        )
        return (
            "--volume",
            f"{workspace}:/workspace",
            "--volume",
            f"{artifacts}:/artifacts",
            *state_options,
        )

    def _start_proxy(self, network: str, spec: ContainerSpec) -> str:
        labels = ("--label", self._instance_label, "--label", f"{EGRESS_LABEL}={network}")
        self._invoke("network", "create", "--internal", "--disable-dns", *labels, "--", network)
        self._start(
            "--name",
            network,
            *labels,
            "--network",
            EGRESS_NETWORK,
            "--network",
            network,
            *_ISOLATION_OPTIONS,
            *_PROXY_LIMITS,
            "--",
            spec.image,
            "python3",
            "-I",
            "-c",
            _PROXY_SOURCE,
            str(PROXY_PORT),
            *sorted(spec.egress.hosts),
        )
        self._await_proxy(network)
        address = f'{{{{(index .NetworkSettings.Networks "{network}").IPAddress}}}}'
        ip = self._invoke("container", "inspect", "--format", address, "--", network).strip()
        if not ip:
            raise RuntimeError(f"The network proxy {network} has no address on its network")
        return ip

    def _await_proxy(self, network: str) -> None:
        follow = (self._binary, "logs", "--follow", "--", network)
        lines = self._commands.follow(follow, PROXY_START_SECONDS)
        try:
            first = next(iter(lines), "").strip()
        except NodeTimeoutError:
            first = ""
        finally:
            if isinstance(lines, Generator):
                lines.close()
        if first != _PROXY_READY:
            detail = first or f"no answer within {PROXY_START_SECONDS} seconds"
            raise RuntimeError(f"The network proxy {network} did not start: {detail}")

    def _egress_network(self, container_id: str) -> str | None:
        found = self._invoke("ps", "--all", "--filter", f"id={container_id}", "--format", "json")
        return next((c.Labels.get(EGRESS_LABEL) for c in _Listings.validate_json(found)), None)

    def _remove_egress(self, network: str) -> None:
        remove = ("rm", "--force", "--time", "0")
        self._invoke(*remove, "--ignore", "--", network)
        self._invoke(*remove, "--filter", f"label={EGRESS_LABEL}={network}")
        if self._network_exists(network):
            try:
                self._invoke("network", "rm", "--", network)
            except RuntimeError:
                if self._network_exists(network):
                    raise

    def _network_exists(self, network: str) -> bool:
        found = self._invoke("network", "ls", "--quiet", "--filter", f"name=^{network}$")
        return bool(found.strip())

    def remove_abandoned_networks(self) -> None:
        label = f"label={self._instance_label}"
        networks = set(self._invoke("network", "ls", "--quiet", "--filter", label).split())
        networks |= {found.Labels[EGRESS_LABEL] for found in self._listed() if found.is_proxy}
        networks -= self._launching
        if networks:
            networks -= {
                found.Labels.get(EGRESS_LABEL) for found in self._listed() if not found.is_proxy
            }
        failures: list[Exception] = []
        for network in networks:
            try:
                self._remove_egress(network)
            except (RuntimeError, OSError) as exc:
                failures.append(exc)
        if failures:
            raise ExceptionGroup("Not every abandoned network is removed", failures)

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None:
        network = self._egress_network(container_id)
        if network is None:
            return None
        self._invoke("stop", "--ignore", "--time", str(PROXY_STOP_SECONDS), "--", network)
        return _summary(network, self._invoke("logs", "--tail", "1", "--", network).strip())

    def _start(self, *arguments: str, may_start: Callable[[], bool] = lambda: True) -> str:
        try:
            container_id = self._invoke("create", *arguments).strip()
            if not may_start():
                raise StartRefusedError
            self._invoke("start", "--", container_id)
            return container_id
        except NodeTimeoutError:
            raise
        except RuntimeError as exc:
            self._require_cgroup_controllers(exc)
            raise

    def _require_cgroup_controllers(self, cause: RuntimeError) -> None:
        raw = self._invoke("info", "--format", "{{json .Host.CgroupControllers}}")
        missing = sorted(_CGROUP_CONTROLLERS.difference(_Controllers.validate_json(raw)))
        if missing:
            raise RuntimeError(
                f"Rootless Podman cannot limit sessions: the cgroup controllers "
                f"{', '.join(missing)} are not delegated to your user. Run "
                "'sudo systemctl edit user@.service', add 'Delegate=cpu cpuset io memory pids' "
                "under [Service], then sign out and in again."
            ) from cause

    def stop_container(self, container_id: str) -> None:
        self._invoke("stop", "--ignore", "--", container_id)

    def remove_container(self, container_id: str) -> None:
        network = self._egress_network(container_id)
        self._invoke("rm", "--ignore", "--", container_id)
        if network is not None:
            self._remove_egress(network)

    def discard_container(self, container_id: str) -> None:
        network = self._egress_network(container_id)
        if network is not None:
            self._remove_egress(network)
        self._invoke("rm", "--force", "--time", "0", "--ignore", "--", container_id)

    def inspect_container(self, container_id: str) -> ContainerInfo:
        raw = self._invoke("container", "inspect", "--format", "{{json .}}", "--", container_id)
        inspected = _Inspection.model_validate_json(raw, strict=True)
        return ContainerInfo(
            id=inspected.Id,
            session_id=UUID(inspected.Config.Labels[SESSION_LABEL]),
            node_id=UUID(inspected.Config.Labels[NODE_LABEL]),
            running=inspected.State.Running,
            exit_code=None if inspected.State.Running else inspected.State.ExitCode,
            started=inspected.State.Status not in _UNSTARTED_STATES,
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
            self._invoke("ps", "--all", "--filter", label, "--format", "json")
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
        free_bytes = shutil.disk_usage(path).free
        if free_bytes < self._limits.min_free_bytes:
            raise DiskFullError(
                f"Insufficient disk space at {path}: {free_bytes} bytes available, "
                f"{self._limits.min_free_bytes} required"
            )
        return free_bytes
