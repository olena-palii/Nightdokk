import json
import os
from collections.abc import Iterator
from pathlib import Path
from unittest.mock import Mock
from uuid import uuid4

import pytest

from executor_process import ExecutorProcess
from nightdokk.adapters.podman import LocalPodmanNode, PodmanLimits
from nightdokk.adapters.podman_commands import PodmanCommands
from nightdokk.adapters.podman_stats import PodmanContainerLoad
from nightdokk.core.ports import NodeTimeoutError, NodeUnavailableError
from nightdokk.executor.channel import Call
from nightdokk.executor.container_answers import ContainerAnswers
from nightdokk.executor.folders import DataFolder
from podman_program import INSTANCE

_NODE, _OWNER = uuid4(), str(uuid4())
_PODMAN = """#!/bin/sh
here=$(dirname "$0")
echo "$*" >> "$here/calls"
if grep -qxF "$1 $2" "$here/failing"; then echo "$1 is unhappy" >&2; exit 125; fi
case "$1 $2" in
  'ps --all') cat "$here/listed" ;;
  'create --name') echo proxy ;;
  'create '*) echo agent ;;
  'logs --follow') echo '{"listening": 3128}' ;;
  'info '*) echo '["cpu", "memory", "pids"]' ;;
  'container inspect') echo 10.89.0.2 ;;
  'network ls') printf 'first\\nsecond\\n' ;;
esac
"""


class _Podman:
    def __init__(self, folder: Path) -> None:
        self._folder = folder
        for name, text in (("podman", _PODMAN), ("calls", ""), ("failing", ""), ("listed", "[]")):
            (folder / name).write_text(text, encoding="utf-8")
        (folder / "podman").chmod(0o755)

    def fail_at(self, *commands: str) -> None:
        text = "".join(f"{command}\n" for command in commands)
        (self._folder / "failing").write_text(text, encoding="utf-8")

    def list_containers(self, *found: dict[str, object]) -> None:
        (self._folder / "listed").write_text(json.dumps(found), encoding="utf-8")

    def calls(self, start: str) -> list[str]:
        calls = (self._folder / "calls").read_text(encoding="utf-8").splitlines()
        return [call for call in calls if call.startswith(start)]


@pytest.fixture
def podman(tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch) -> _Podman:
    folder = tmp_path_factory.mktemp("podman")
    monkeypatch.setenv("PATH", str(folder), prepend=os.pathsep)
    return _Podman(folder)


@pytest.fixture
def executor(podman: _Podman, tmp_path: Path) -> Iterator[ExecutorProcess]:
    running = ExecutorProcess(tmp_path / "data", "--min-free-bytes", "0", node=_NODE)
    yield running
    running.end()


def _create(executor: ExecutorProcess, kind: str = "session") -> None:
    sessions = executor.data / "sessions"
    owner = {"kind": kind, "id": _OWNER}
    folder = sessions / _OWNER if kind == "session" else sessions / "checks" / _OWNER
    artifacts = executor.data / "artifacts" / _OWNER if kind == "session" else folder / "artifacts"
    for needed in (folder / "workspace", artifacts):
        needed.mkdir(parents=True, exist_ok=True)
    executor.ask(
        "container.create",
        attempt=str(uuid4()),
        owner=owner,
        workspace=owner,
        image="image",
        command=["true"],
        provider=None,
        hosts=[],
        needs_graphics=False,
    )


def test_a_failed_start_removes_nothing_because_the_agent_may_run(
    podman: _Podman, executor: ExecutorProcess
) -> None:
    _create(executor)
    podman.fail_at("start --")
    with pytest.raises(RuntimeError, match="start is unhappy"):
        executor.ask("container.start", container="agent")
    assert podman.calls("start -- agent") == ["start -- agent"]
    assert podman.calls("rm") == podman.calls("network rm") == []


@pytest.mark.parametrize("responds", [True, False])
def test_a_failed_create_leaves_nothing_and_tells_whether_podman_responds(
    podman: _Podman, executor: ExecutorProcess, responds: bool
) -> None:
    podman.fail_at(
        "create --userns=keep-id:uid=1000,gid=1000", *(() if responds else ("ps --quiet",))
    )
    error = RuntimeError if responds else NodeUnavailableError
    with pytest.raises(error, match="create is unhappy" if responds else "not responding"):
        _create(executor)
    assert len(podman.calls("create")) == 2
    assert len(podman.calls("rm --force")) == 2


def test_a_container_of_another_node_is_left_out(
    podman: _Podman, executor: ExecutorProcess, capfd: pytest.CaptureFixture[str]
) -> None:
    session = str(uuid4())

    def container(name: str, node: str) -> dict[str, object]:
        labels = {"nightdokk.session_id": session, "nightdokk.node_id": node}
        return {"Id": name, "State": "running", "ExitCode": 0, "Labels": labels}

    podman.list_containers(container("foreign", str(uuid4())), container("own", str(_NODE)))
    for _ in range(2):
        found = executor.ask("container.list")[0]["containers"]
        assert [(each["id"], each["attempt"]) for each in found] == [("own", None)]
    assert capfd.readouterr().err.count("foreign") == 1


def test_a_check_works_in_its_own_folders(podman: _Podman, executor: ExecutorProcess) -> None:
    _create(executor, "check")
    check = (executor.data / "sessions" / "checks" / _OWNER).resolve()
    (_, created) = podman.calls("create")
    assert f"--volume {check}/workspace:/workspace" in created
    assert f"--volume {check}/artifacts:/artifacts" in created


def test_every_network_that_cannot_be_removed_is_named(
    podman: _Podman, executor: ExecutorProcess
) -> None:
    podman.fail_at("network rm")
    with pytest.raises(RuntimeError, match=r"(?=.*rm -- first\)).*rm -- second\)"):
        executor.ask("network.remove_abandoned")


def test_an_answer_that_is_late_stays_a_timeout(tmp_path: Path) -> None:
    def hang(_: tuple[str, ...]) -> str:
        raise NodeTimeoutError

    commands = PodmanCommands(hang, answers=lambda _: True)
    limits = PodmanLimits(min_free_bytes=0)
    podman = Path("/configured/podman")
    node = LocalPodmanNode(podman, INSTANCE, limits=limits, commands=commands)
    load = PodmanContainerLoad(podman, INSTANCE, limits, commands)
    container = {"container": "agent"}
    asked = {
        "container.start": container,
        "container.stop": container,
        "container.remove": container,
        "container.discard": container,
        "container.inspect": container,
        "container.release_network": container,
        "container.list": {},
        "container.load": {},
        "network.remove_abandoned": {},
    }
    handlers = ContainerAnswers(_NODE, node, load, DataFolder(tmp_path)).handlers
    found = {handler.method.name: handler for handler in handlers}
    for method, params in asked.items():
        handler = found[method]
        with pytest.raises(NodeTimeoutError):
            handler.answer(handler.method.params.model_validate(params), Mock(spec=Call))
