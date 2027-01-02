import os
import shutil
import subprocess
from collections.abc import Generator
from pathlib import Path
from uuid import NAMESPACE_URL, uuid4, uuid5

import pytest

from executor_process import running_executor
from nightdokk.adapters.podman import SESSION_LABEL, LocalPodmanNode, PodmanLimits
from nightdokk.adapters.podman_commands import OnStop, PodmanCommands
from nightdokk.adapters.providers.antigravity import AntigravityProvider
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.adapters.providers.codex import CodexProvider
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.ports import ContainerSpec, NodeTimeoutError
from nightdokk.core.provider_limits import LimitRequest
from nightdokk.executor.errors import NoSuchContainerError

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
    "stat -c '%U %a' /etc/claude-code/managed-settings.json; "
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
    expected = ["1000", "1 true", "CapEff:\t0000000000000000", "read-only-root", "root 644", "kept"]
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


def test_each_container_of_a_run_reads_and_writes_the_folders_of_the_run(
    tmp_path: Path,
) -> None:
    assert PODMAN is not None
    workspace, artifacts = tmp_path / "run" / "workspace", tmp_path / "artifacts"
    workspace.mkdir(parents=True)
    artifacts.mkdir()
    script = (
        "echo step >> steps; cp steps /artifacts/seen; "
        "cat steps /home/agent/.gemini/config/hooks.json"
    )
    volume = f"nightdokk-smoke-{uuid4()}"

    def throwaway(arguments: tuple[str, ...]) -> str:
        return _podman(*(part.replace("nightdokk-antigravity-state", volume) for part in arguments))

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
        workspace,
        artifacts,
        ("/bin/sh", "-ec", script),
        "antigravity",
        egress=EgressPolicy(frozenset()),
    )
    containers: list[str] = []
    try:
        for steps in (["step"], ["step", "step"]):
            containers.append(node.start_container(spec))
            _podman(PODMAN, "wait", containers[-1])
            assert _podman(PODMAN, "logs", containers[-1]).splitlines() == [*steps, "{}"]
            assert (artifacts / "seen").read_text(encoding="utf-8").splitlines() == steps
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


def test_what_a_cut_off_launch_left_is_found_and_removed(tmp_path: Path) -> None:
    assert PODMAN is not None
    podman = PODMAN
    instance, agents = uuid4(), list[str]()

    def cut_off(arguments: tuple[str, ...]) -> str:
        if arguments[1] == "rm" or f"{SESSION_LABEL}={cut.session_id}" in arguments:
            raise NodeTimeoutError
        return _podman(*arguments)

    def left(kind: tuple[str, ...]) -> list[str]:
        label = f"label=nightdokk.instance_id={instance}"
        return _podman(podman, *kind, "--quiet", "--filter", label).split()

    command, policy = ("/bin/sh", "-c", "sleep 60"), EgressPolicy(frozenset())
    cut, kept = (
        ContainerSpec(uuid4(), uuid4(), IMAGE, tmp_path, tmp_path, command, None, policy)
        for _ in range(2)
    )
    limits = PodmanLimits(min_free_bytes=0)
    node = LocalPodmanNode(Path(podman), instance, limits=limits)
    broken = LocalPodmanNode(
        Path(podman), instance, limits=limits, commands=PodmanCommands(cut_off)
    )
    try:
        agents.append(node.start_container(kept))
        with pytest.raises(NodeTimeoutError):
            broken.start_container(cut)
        assert (len(left(("network", "ls"))), len(left(("ps", "--all")))) == (2, 3)
        node.remove_abandoned_networks()
        assert (len(left(("network", "ls"))), len(left(("ps", "--all")))) == (1, 2)
        assert node.inspect_container(agents[0]).running
    finally:
        for agent in agents:
            node.discard_container(agent)
        node.remove_abandoned_networks()
    assert (left(("network", "ls")), left(("ps", "--all"))) == ([], [])


@pytest.mark.parametrize(
    ("name", "provider"),
    [
        ("claude", ClaudeProvider("claude")),
        ("codex", CodexProvider("codex")),
        ("antigravity", AntigravityProvider("agy")),
    ],
)
def test_a_signed_out_provider_says_it_has_no_limits_and_leaves_nothing_behind(
    name: str, provider: ClaudeProvider | CodexProvider | AntigravityProvider
) -> None:
    assert PODMAN is not None
    volume = f"nightdokk-smoke-{uuid4()}"
    instance = uuid4()

    def with_throwaway(arguments: tuple[str, ...]) -> tuple[str, ...]:
        replaced = tuple(part.replace(f"nightdokk-{name}-state", volume) for part in arguments)
        assert replaced != arguments
        return replaced

    def converse(
        arguments: tuple[str, ...], typed: tuple[str, ...], seconds: float, on_stop: OnStop
    ) -> Generator[str]:
        return PodmanCommands().converse(with_throwaway(arguments), typed, seconds, on_stop)

    node = LocalPodmanNode(Path(PODMAN), instance, commands=PodmanCommands(converse=converse))
    request = LimitRequest(name, IMAGE, provider.api_hosts, provider.limit_question())
    try:
        assert node.ask_limits(request) == ()
    finally:
        _podman(PODMAN, "volume", "rm", "--force", volume)
    mine = f"label=nightdokk.instance_id={instance}"
    leftovers = _podman(PODMAN, "ps", "--all", "--quiet", "--filter", mine)
    networks = _podman(PODMAN, "network", "ls", "--quiet", "--filter", mine)
    assert (leftovers, networks) == ("", "")


def test_the_executor_starts_only_a_container_it_was_told_to_start(tmp_path: Path) -> None:
    assert PODMAN is not None
    owner, attempt = {"kind": "session", "id": str(uuid4())}, str(uuid4())
    data = tmp_path / "data"
    for folder in (data / "sessions" / owner["id"] / "workspace", data / "artifacts" / owner["id"]):
        folder.mkdir(parents=True)
    with running_executor(data) as executor:

        def state(container: str) -> tuple[str, bool, bool, int | None]:
            found = executor.ask("container.inspect", container=container)[0]
            (listed,) = executor.ask("container.list")[0]["containers"]
            assert listed["id"] == container
            assert listed["started"] == found["started"]
            return found["attempt"], found["started"], found["running"], found["exit_code"]

        container = executor.ask(
            "container.create",
            attempt=attempt,
            owner=owner,
            workspace=owner,
            image=IMAGE,
            command=["/bin/sh", "-c", "echo made > /workspace/result; exit 3"],
            provider=None,
            hosts=[],
            needs_graphics=False,
        )[0]["container"]
        try:
            assert state(container)[:3] == (attempt, False, False)
            executor.ask("network.remove_abandoned")
            executor.ask("container.start", container=container)
            assert _podman(PODMAN, "wait", container).strip() == "3"
            assert state(container) == (attempt, True, False, 3)
            result = data / "sessions" / owner["id"] / "workspace" / "result"
            assert result.read_text(encoding="utf-8") == "made\n"
        finally:
            executor.ask("container.discard", container=container)
        assert executor.ask("container.list")[0]["containers"] == []
        executor.ask("container.discard", container=container)
        with pytest.raises(NoSuchContainerError):
            executor.ask("container.start", container=container)
    instance = uuid5(NAMESPACE_URL, data.resolve().as_uri())
    label = f"label=nightdokk.instance_id={instance}"
    assert _podman(PODMAN, "ps", "--all", "--quiet", "--filter", label) == ""
    assert _podman(PODMAN, "network", "ls", "--quiet", "--filter", label) == ""
