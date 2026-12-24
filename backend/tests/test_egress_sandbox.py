import os
import shutil
import subprocess
from pathlib import Path
from uuid import uuid4

import pytest

from nightdokk.adapters.podman import LocalPodmanNode, PodmanLimits
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.models import BlockedHost, NetworkBlockedPayload
from nightdokk.core.ports import ContainerSpec

IMAGE = os.environ.get("NIGHTDOKK_SMOKE_IMAGE", "")
PODMAN = shutil.which("podman")

pytestmark = [
    pytest.mark.podman,
    pytest.mark.skipif(PODMAN is None, reason="podman is not on PATH"),
    pytest.mark.skipif(not IMAGE, reason="set NIGHTDOKK_SMOKE_IMAGE to a built session image"),
]

_PROBE = (
    "curl -s -o /dev/null -w 'proxy allowed %{http_code}\\n' https://example.com/; "
    "curl -s -o /dev/null -w 'proxy blocked %{http_connect}\\n' https://example.org/; "
    "curl -s --noproxy '*' -m 5 --resolve example.com:443:1.1.1.1 https://example.com/ "
    '>/dev/null; echo "direct ip exit $?"; '
    'getent hosts example.com >/dev/null; echo "dns exit $?"; '
    "python3 -c 'import socket; socket.create_connection((\"1.1.1.1\", 53), timeout=5)' "
    '2>/dev/null; echo "direct socket exit $?"'
)


def _podman(*arguments: str) -> str:
    assert PODMAN is not None
    return subprocess.run((PODMAN, *arguments), check=True, capture_output=True, text=True).stdout


def test_only_allowed_hosts_answer_and_direct_connections_fail(tmp_path: Path) -> None:
    assert PODMAN is not None
    instance = uuid4()
    node = LocalPodmanNode(Path(PODMAN), instance, limits=PodmanLimits(min_free_bytes=0))
    spec = ContainerSpec(
        uuid4(),
        uuid4(),
        IMAGE,
        tmp_path,
        tmp_path,
        ("/bin/sh", "-c", _PROBE),
        "none",
        egress=EgressPolicy(frozenset({"example.com"})),
    )
    container = node.start_container(spec)
    try:
        assert _podman("wait", container).strip() == "0"
        assert _podman("logs", container).splitlines() == [
            "proxy allowed 200",
            "proxy blocked 403",
            "direct ip exit 7",
            "dns exit 2",
            "direct socket exit 1",
        ]
        assert node.release_network(container) == NetworkBlockedPayload(
            hosts=(BlockedHost(host="example.org", count=1),), more_hosts=0
        )
    finally:
        node.remove_container(container)
    mine = f"label=nightdokk.instance_id={instance}"
    leftovers = _podman("ps", "--all", "--quiet", "--filter", mine)
    networks = _podman("network", "ls", "--quiet", "--filter", mine)
    assert (leftovers, networks) == ("", "")
