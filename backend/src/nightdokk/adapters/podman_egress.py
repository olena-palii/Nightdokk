import inspect
import json
from collections.abc import Callable, Generator
from contextlib import contextmanager
from uuid import uuid4

from nightdokk.adapters import egress_proxy
from nightdokk.adapters.podman_commands import PodmanCli
from nightdokk.adapters.podman_logs import LOG_OPTIONS
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.ports import NodeTimeoutError

EGRESS_LABEL = "nightdokk.egress"
EGRESS_NETWORK = "podman"
PROXY_PORT = 3128
PROXY_START_SECONDS = 30
ISOLATION_OPTIONS = (
    "--cap-drop=ALL",
    "--security-opt",
    "no-new-privileges",
    "--read-only",
    "--read-only-tmpfs=false",
    "--http-proxy=false",
)
_PROXY_LIMITS = ("--pids-limit", "64", "--cpus", "1", "--memory", "128m", "--memory-swap", "128m")
_PROXY_SOURCE = inspect.getsource(egress_proxy)
_PROXY_READY = json.dumps({"listening": PROXY_PORT})
_NO_PROXY = "localhost,127.0.0.1,::1"


def proxy_variables(address: str) -> dict[str, str]:
    url = f"http://{address}:{PROXY_PORT}"
    names = {"HTTPS_PROXY": url, "HTTP_PROXY": url, "NO_PROXY": _NO_PROXY}
    return {**names, **{name.lower(): value for name, value in names.items()}}


def _require(is_wanted: Callable[[], bool]) -> None:
    if not is_wanted():
        raise StartRefusedError


class EgressNetworks:
    def __init__(self, cli: PodmanCli, instance_label: str) -> None:
        self._cli = cli
        self._instance_label = instance_label
        self.launching: set[str] = set()

    @contextmanager
    def launch(
        self, image: str, hosts: frozenset[str], is_wanted: Callable[[], bool] = lambda: True
    ) -> Generator[tuple[str, str]]:
        network = f"nightdokk-egress-{uuid4()}"
        self.launching.add(network)
        try:
            yield network, self._start_proxy(network, (image, *sorted(hosts)), is_wanted)
        except BaseException as exc:
            try:
                self.remove(network)
            except (RuntimeError, OSError) as cleanup:
                exc.add_note(f"Removing {network} failed too: {cleanup}")
            raise
        finally:
            self.launching.discard(network)

    def _start_proxy(
        self, network: str, image_and_hosts: tuple[str, ...], is_wanted: Callable[[], bool]
    ) -> str:
        image, *hosts = image_and_hosts
        _require(is_wanted)
        labels = ("--label", self._instance_label, "--label", f"{EGRESS_LABEL}={network}")
        self._cli.invoke("network", "create", "--internal", "--disable-dns", *labels, "--", network)
        _require(is_wanted)
        self._cli.start(
            "--name",
            network,
            *labels,
            "--network",
            EGRESS_NETWORK,
            "--network",
            network,
            *ISOLATION_OPTIONS,
            *LOG_OPTIONS,
            *_PROXY_LIMITS,
            "--",
            image,
            "python3",
            "-I",
            "-c",
            _PROXY_SOURCE,
            str(PROXY_PORT),
            *hosts,
            may_start=is_wanted,
        )
        _require(is_wanted)
        self._await_proxy(network)
        _require(is_wanted)
        address = f'{{{{(index .NetworkSettings.Networks "{network}").IPAddress}}}}'
        ip = self._cli.invoke("container", "inspect", "--format", address, "--", network).strip()
        if not ip:
            raise RuntimeError(f"The network proxy {network} has no address on its network")
        _require(is_wanted)
        return ip

    def _await_proxy(self, network: str) -> None:
        lines = self._cli.follow(PROXY_START_SECONDS, "logs", "--follow", "--", network)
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

    def remove(self, network: str) -> None:
        remove = ("rm", "--force", "--time", "0")
        self._cli.invoke(*remove, "--ignore", "--", network)
        self._cli.invoke(*remove, "--filter", f"label={EGRESS_LABEL}={network}")
        if self._network_exists(network):
            try:
                self._cli.invoke("network", "rm", "--", network)
            except RuntimeError:
                if self._network_exists(network):
                    raise

    def _network_exists(self, network: str) -> bool:
        found = self._cli.invoke("network", "ls", "--quiet", "--filter", f"name=^{network}$")
        return bool(found.strip())
