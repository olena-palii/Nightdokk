import json
from collections.abc import Callable, Iterator
from itertools import pairwise
from pathlib import Path
from subprocess import STDOUT
from uuid import uuid4

import pytest

from nightdokk.adapters.podman_commands import Errors, PodmanCommands
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.ports import ContainerSpec, NodeTimeoutError
from podman_program import INSTANCE, NodeOf


class StatefulPodman:
    def __init__(self) -> None:
        self.networks: list[str] = []
        self.containers: dict[str, dict[str, str]] = {}
        self.before: Callable[[tuple[str, ...]], None] = lambda _: None
        self.after: Callable[[tuple[str, ...]], None] = lambda _: None

    def commands(self) -> PodmanCommands:
        return PodmanCommands(self, self.follow)

    def follow(
        self, _: tuple[str, ...], __: float | None, _errors: Errors = STDOUT
    ) -> Iterator[str]:
        yield '{"listening": 3128}\n'

    def __call__(self, arguments: tuple[str, ...]) -> str:
        self.before(arguments[1:])
        answer = self._answer(arguments[1:])
        self.after(arguments[1:])
        return answer

    def _answer(self, arguments: tuple[str, ...]) -> str:
        match arguments:
            case ("network", "create", *_):
                self.networks.append(arguments[-1])
            case ("network", "ls", *_, wanted):
                name = wanted.removeprefix("name=^").removesuffix("$")
                every = wanted == f"label=nightdokk.instance_id={INSTANCE}"
                return "\n".join(found for found in self.networks if every or found == name)
            case ("network", "rm", _, name):
                if name not in self.networks:
                    raise RuntimeError("network not found")
                self.networks.remove(name)
            case ("create", *_):
                return self._create(arguments)
            case ("container", "inspect", *_):
                return "10.89.0.2"
            case ("ps", *_):
                return self._list(arguments)
            case ("rm", *_):
                self._remove(arguments)
            case _:
                pass
        return ""

    def _create(self, arguments: tuple[str, ...]) -> str:
        values = [b for a, b in pairwise(arguments) if a == "--label"]
        labels = dict(value.split("=", 1) for value in values)
        name = arguments[arguments.index("--name") + 1] if "--name" in arguments else "agent"
        self.containers[name] = labels
        return name

    def _list(self, arguments: tuple[str, ...]) -> str:
        wanted = arguments[arguments.index("--filter") + 1]
        found = {
            name: labels
            for name, labels in self.containers.items()
            if wanted.startswith("label=") or wanted == f"id={name}"
        }
        return json.dumps(
            [{"Id": name, "State": "running", "Labels": labels} for name, labels in found.items()]
        )

    def _remove(self, arguments: tuple[str, ...]) -> None:
        if "--filter" in arguments:
            network = arguments[-1].removeprefix("label=nightdokk.egress=")
            gone = [
                name
                for name, labels in self.containers.items()
                if labels.get("nightdokk.egress") == network
            ]
        else:
            gone = [arguments[-1]]
        for name in gone:
            self.containers.pop(name, None)


def _spec(folder: Path) -> ContainerSpec:
    policy = EgressPolicy(frozenset())
    return ContainerSpec(uuid4(), uuid4(), "image", folder, folder, ("sh",), None, policy)


def _hang_on(podman: StatefulPodman, *hanging: tuple[str, ...]) -> None:
    def hang(arguments: tuple[str, ...]) -> None:
        if any(arguments[: len(command)] == command for command in hanging):
            raise NodeTimeoutError

    podman.before = hang


@pytest.mark.parametrize("hangs", [("start",), ("create",)])
def test_what_a_failed_launch_could_not_remove_is_removed_later(
    node_of: NodeOf, tmp_path: Path, hangs: tuple[str, ...]
) -> None:
    podman = StatefulPodman()
    node = node_of(podman.commands())
    _hang_on(podman, hangs, ("rm",))
    with pytest.raises(NodeTimeoutError):
        node.start_container(_spec(tmp_path))
    assert podman.networks
    assert bool(podman.containers) is (hangs == ("start",))

    podman.before = lambda _: None
    node.remove_abandoned_networks()

    assert (podman.networks, podman.containers) == ([], {})


@pytest.mark.parametrize("remove", ["remove_container", "discard_container"])
def test_a_proxy_is_removed_later_when_the_answer_about_its_container_is_late(
    node_of: NodeOf, tmp_path: Path, remove: str
) -> None:
    podman = StatefulPodman()
    node = node_of(podman.commands())
    agent = node.start_container(_spec(tmp_path))

    def answer_late(arguments: tuple[str, ...]) -> None:
        if arguments[0] == "rm":
            raise NodeTimeoutError

    podman.after = answer_late
    with pytest.raises(NodeTimeoutError):
        getattr(node, remove)(agent)
    podman.after = lambda _: None
    if podman.containers.get("agent"):
        node.discard_container(agent)
    else:
        node.remove_abandoned_networks()

    assert (podman.networks, podman.containers) == ([], {})


def test_a_network_with_an_agent_stays_and_an_abandoned_one_beside_it_goes(
    node_of: NodeOf, tmp_path: Path
) -> None:
    podman = StatefulPodman()
    node = node_of(podman.commands())
    node.start_container(_spec(tmp_path))
    used, containers = list(podman.networks), dict(podman.containers)
    podman.networks.append("nightdokk-egress-abandoned")

    node.remove_abandoned_networks()

    assert (podman.networks, podman.containers) == (used, containers)


def test_no_step_of_a_launch_loses_its_network_to_the_cleanup(
    node_of: NodeOf, tmp_path: Path
) -> None:
    podman = StatefulPodman()
    node = node_of(podman.commands())
    steps: list[str] = []

    def clean_up(arguments: tuple[str, ...]) -> None:
        podman.after = lambda _: None
        node.remove_abandoned_networks()
        steps.append(arguments[0])
        podman.after = clean_up

    podman.after = clean_up
    node.start_container(_spec(tmp_path))

    assert steps == ["network", "create", "start", "container", "create", "start"]
    assert len(podman.networks) == 1
    assert len(podman.containers) == 2


@pytest.mark.parametrize("ends", ["network", "ps"])
def test_a_launch_that_ends_while_the_cleanup_looks_keeps_its_network(
    node_of: NodeOf, tmp_path: Path, ends: str
) -> None:
    podman = StatefulPodman()
    node = node_of(podman.commands())
    launching: list[str] = []

    def finish_the_launch(arguments: tuple[str, ...]) -> None:
        if arguments[0] == ends:
            podman.after = lambda _: None
            network = launching[0]
            podman.containers["agent"] = {
                "nightdokk.egress": network,
                "nightdokk.session_id": str(uuid4()),
            }

    network = "nightdokk-egress-new"
    launching.append(network)
    podman.networks.append(network)
    podman.containers[network] = {"nightdokk.egress": network}
    podman.after = finish_the_launch
    node.remove_abandoned_networks()

    assert podman.networks == [network]
    assert set(podman.containers) == {network, "agent"}


def test_one_network_that_cannot_be_removed_does_not_hold_back_the_next(node_of: NodeOf) -> None:
    podman = StatefulPodman()
    podman.networks = ["stuck", "free"]

    def refuse(arguments: tuple[str, ...]) -> None:
        if arguments[:2] == ("network", "rm") and arguments[-1] == "stuck":
            raise RuntimeError("network is being used")

    podman.before = refuse
    with pytest.raises(ExceptionGroup):
        node_of(podman.commands()).remove_abandoned_networks()

    assert podman.networks == ["stuck"]


def test_a_network_that_someone_else_just_removed_is_no_failure(node_of: NodeOf) -> None:
    podman = StatefulPodman()
    podman.networks = ["gone"]

    def remove_first(arguments: tuple[str, ...]) -> None:
        if arguments[:2] == ("network", "rm"):
            podman.networks.clear()

    podman.before = remove_first
    node_of(podman.commands()).remove_abandoned_networks()

    assert podman.networks == []
