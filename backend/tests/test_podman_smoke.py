import os
import shutil
import subprocess
from pathlib import Path
from uuid import uuid4

import pytest

from nightdokk.adapters.podman import LocalPodmanNode, PodmanCommands, PodmanLimits
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.ports import ContainerSpec

IMAGE = os.environ.get("NIGHTDOKK_SMOKE_IMAGE", "")
PODMAN = shutil.which("podman")

pytestmark = [
    pytest.mark.podman,
    pytest.mark.skipif(PODMAN is None, reason="podman is not on PATH"),
    pytest.mark.skipif(not IMAGE, reason="set NIGHTDOKK_SMOKE_IMAGE to a built session image"),
]

_PROBE = (
    "id -u; "
    'echo "$DISABLE_AUTOUPDATER $AGY_CLI_DISABLE_AUTO_UPDATE"; '
    "grep CapEff /proc/self/status; "
    "touch /usr/local/probe 2>/dev/null || echo read-only-root; "
    "echo kept >> /home/agent/.claude/probe; "
    "cat /home/agent/.claude/probe"
)


def _podman(*arguments: str) -> str:
    return subprocess.run(arguments, check=True, capture_output=True, text=True).stdout


def test_hardened_container_keeps_the_provider_volume_and_no_self_update(tmp_path: Path) -> None:
    assert PODMAN is not None
    volume = f"nightdokk-smoke-{uuid4()}"

    def throwaway(arguments: tuple[str, ...]) -> str:
        return _podman(*(part.replace("nightdokk-claude-state", volume) for part in arguments))

    node = LocalPodmanNode(
        Path(PODMAN),
        uuid4(),
        limits=PodmanLimits(min_free_bytes=0),
        commands=PodmanCommands(throwaway),
    )
    spec = ContainerSpec(
        uuid4(),
        uuid4(),
        IMAGE,
        tmp_path,
        tmp_path,
        ("/bin/sh", "-ec", _PROBE),
        "claude",
        egress=EgressPolicy(frozenset()),
    )
    expected = ["1000", "1 true", "CapEff:\t0000000000000000", "read-only-root", "kept"]
    containers: list[str] = []
    try:
        for lines in (expected, [*expected, "kept"]):
            containers.append(node.start_container(spec))
            assert _podman(PODMAN, "wait", containers[-1]).strip() == "0"
            assert _podman(PODMAN, "logs", containers[-1]).splitlines() == lines
    finally:
        for container in containers:
            node.remove_container(container)
        _podman(PODMAN, "volume", "rm", "--force", volume)
