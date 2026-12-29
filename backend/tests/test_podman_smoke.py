import os
import shutil
import subprocess
from pathlib import Path
from uuid import uuid4

import pytest

from nightdokk.adapters.podman import LocalPodmanNode, PodmanLimits
from nightdokk.adapters.podman_commands import PodmanCommands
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


def test_a_container_that_never_started_is_recognised_and_cannot_start_later(
    tmp_path: Path,
) -> None:
    assert PODMAN is not None
    podman = PODMAN

    def without_the_last_start(arguments: tuple[str, ...]) -> str:
        if arguments[1] == "start" and "--userns=keep-id:uid=1000,gid=1000" in last_created:
            raise KeyboardInterrupt
        if arguments[1] == "create":
            last_created[:] = arguments
        if not cleaning and (arguments[1] == "rm" or arguments[1:3] == ("network", "ls")):
            return ""
        return _podman(*arguments)

    last_created: list[str] = []
    cleaning: list[bool] = []
    node = LocalPodmanNode(
        Path(podman),
        uuid4(),
        limits=PodmanLimits(min_free_bytes=0),
        commands=PodmanCommands(without_the_last_start),
    )
    egress = EgressPolicy(frozenset())
    command = ("/bin/sh", "-c", "sleep 60")
    spec = ContainerSpec(uuid4(), uuid4(), IMAGE, tmp_path, tmp_path, command, None, egress=egress)
    try:
        with pytest.raises(KeyboardInterrupt):
            node.start_container(spec)
        (left,) = node.list_managed_containers()
        assert (left.started, left.running, left.exit_code) == (False, False, 0)
        assert not node.inspect_container(left.id).started
    finally:
        cleaning.append(True)
        for found in node.list_managed_containers():
            node.discard_container(found.id)
    assert node.list_managed_containers() == []
    with pytest.raises(subprocess.CalledProcessError):
        _podman(podman, "start", left.id)
