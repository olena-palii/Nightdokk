import json
import os
import socket
import sys
from collections.abc import Generator, Iterator
from contextlib import contextmanager
from pathlib import Path
from subprocess import STDOUT
from tempfile import TemporaryDirectory
from threading import Thread
from typing import Any, Protocol
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from executor_process import ExecutorProcess
from nightdokk.adapters.podman import PodmanLimits
from nightdokk.adapters.podman_commands import PodmanCommands, never_stopped
from nightdokk.core.models import NetworkBlockedPayload
from nightdokk.core.ports import ContainerInfo, ContainerSpec, NodeTimeoutError
from nightdokk.core.provider_limits import LimitReading, LimitRequest

_PROGRAM = """#!{python} -IS
import json, socket, sys
with socket.socket(socket.AF_UNIX) as connection:
    connection.connect({address!r})
    typed = [sys.stdin.readline()] if "--interactive" in sys.argv else []
    with connection.makefile("rw", encoding="utf-8") as talk:
        print(json.dumps([sys.argv[1:], typed]), file=talk, flush=True)
        for line in talk:
            stream, said = json.loads(line)
            if stream == "code":
                sys.exit(said)
            print(said, end="", file=getattr(sys, stream), flush=True)
sys.exit("The test gave no answer")
"""


INSTANCE = UUID(int=1)
NODE = UUID(int=2)
NO_DISK_GUARD = PodmanLimits(min_free_bytes=0)


class PodmanNode(Protocol):
    def start_container(self, spec: ContainerSpec) -> str: ...

    def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]: ...

    def workspace_problem(self, provider: str, workspace: Path) -> str | None: ...

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None: ...

    def remove_container(self, container_id: str) -> None: ...

    def discard_container(self, container_id: str) -> None: ...

    def remove_abandoned_networks(self) -> None: ...

    def inspect_container(self, container_id: str) -> ContainerInfo: ...

    def list_managed_containers(self) -> list[ContainerInfo]: ...


class NodeOf(Protocol):
    def __call__(
        self, commands: PodmanCommands, limits: PodmanLimits = NO_DISK_GUARD
    ) -> PodmanNode: ...


_PROBES = (("container", "exists"), ("ps", "--quiet", "--last"))


class PodmanProgram:
    def __init__(self, commands: PodmanCommands, data: Path) -> None:
        self._commands = commands
        self._own_instance = str(uuid5(NAMESPACE_URL, data.resolve().as_uri()))
        self.timed_out: NodeTimeoutError | None = None

    def _seen(self, arguments: list[str]) -> tuple[str, ...]:
        seen = [part.replace(self._own_instance, str(INSTANCE)) for part in arguments]
        attempts = [at for at, part in enumerate(seen) if part.startswith("nightdokk.attempt_id=")]
        for at in attempts:
            del seen[at - 1 : at + 1]
        return ("/configured/podman", *seen)

    def _lines(self, arguments: list[str], typed: list[str]) -> Iterator[str]:
        if any(tuple(arguments[: len(probe)]) == probe for probe in _PROBES):
            return iter(())
        seen = self._seen(arguments)
        if seen[1:3] == ("logs", "--follow"):
            return self._commands.follow(seen, None, STDOUT)
        if seen[1] == "run":
            lines = tuple(line.removesuffix("\n") for line in typed)
            return self._commands.converse(seen, lines, 0, never_stopped)
        return iter((self._commands.run(seen),))

    def _answer(self, connection: socket.socket) -> None:
        with connection, connection.makefile("rw", encoding="utf-8") as talk:

            def say(stream: str, said: str | int) -> None:
                print(json.dumps([stream, said]), file=talk, flush=True)

            arguments, typed = json.loads(talk.readline())
            try:
                for line in self._lines(arguments, typed):
                    say("stdout", line)
            except RuntimeError as exc:
                if isinstance(exc, NodeTimeoutError):
                    self.timed_out = exc
                say("stderr", str(exc))
                say("code", 125)
            else:
                say("code", 0)

    def serve(self, listening: socket.socket) -> None:
        while True:
            try:
                connection, _ = listening.accept()
            except OSError:
                return
            Thread(target=self._answer, args=(connection,), daemon=True).start()


class NodeThroughExecutor:
    def __init__(self, podman: PodmanProgram, executor: ExecutorProcess) -> None:
        self._podman = podman
        self._executor = executor
        self._data = executor.data

    def _ask(self, method: str, **params: object) -> tuple[dict[str, Any], list[str]]:
        self._podman.timed_out = None
        try:
            return self._executor.ask(method, **params)
        except RuntimeError as exc:
            if self._podman.timed_out is not None:
                raise self._podman.timed_out from exc
            raise

    def _lay(self, folder: Path, place: Path) -> None:
        place.parent.mkdir(parents=True, exist_ok=True)
        place.symlink_to(folder)

    def _workspace(self, folder: Path) -> dict[str, str]:
        session = str(uuid4())
        self._lay(folder, self._data / "sessions" / session / "workspace")
        return {"kind": "session", "id": session}

    def start_container(self, spec: ContainerSpec) -> str:
        owner = str(spec.session_id)
        self._lay(spec.artifacts, self._data / "artifacts" / owner)
        answer, _ = self._ask(
            "container.create",
            attempt=str(uuid4()),
            owner={"kind": "session", "id": owner},
            workspace=self._workspace(spec.workspace),
            image=spec.image,
            command=spec.command,
            provider=spec.provider,
            hosts=sorted(spec.egress.hosts),
            needs_graphics=spec.needs_graphics,
        )
        container = str(answer["container"])
        self._ask("container.start", container=container)
        return container

    def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]:
        question = request.question
        _, lines = self._ask(
            "limits.ask",
            provider=request.provider,
            image=request.image,
            hosts=sorted(request.hosts),
            command=question.command,
            input_lines=question.input_lines,
        )
        answers = [answer for line in lines if (answer := question.read_answer(line)) is not None]
        if not answers:
            raise RuntimeError(f"{request.provider} ended without naming its usage limits")
        return answers[0]

    def workspace_problem(self, provider: str, workspace: Path) -> str | None:
        place = self._workspace(workspace)
        answer, _ = self._ask("container.workspace_problem", provider=provider, workspace=place)
        problem = answer["problem"]
        return None if problem is None else str(problem)

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None:
        blocked = self._ask("container.release_network", container=container_id)[0]["blocked"]
        if blocked is None:
            return None
        return NetworkBlockedPayload.model_validate_json(json.dumps(blocked))

    def remove_container(self, container_id: str) -> None:
        self._ask("container.remove", container=container_id)

    def discard_container(self, container_id: str) -> None:
        self._ask("container.discard", container=container_id)

    def remove_abandoned_networks(self) -> None:
        try:
            self._ask("network.remove_abandoned")
        except RuntimeError as exc:
            if str(exc).startswith("Not every abandoned network is removed: "):
                raise ExceptionGroup("abandoned networks", [exc]) from exc
            raise

    def _info(self, state: dict[str, Any]) -> ContainerInfo:
        return ContainerInfo(
            state["id"],
            UUID(state["session"]),
            NODE,
            running=state["running"],
            exit_code=state["exit_code"],
            network_open=state["network_open"],
            started=state["started"],
            attempt=None if state["attempt"] is None else UUID(state["attempt"]),
        )

    def inspect_container(self, container_id: str) -> ContainerInfo:
        return self._info(self._ask("container.inspect", container=container_id)[0])

    def list_managed_containers(self) -> list[ContainerInfo]:
        return [self._info(state) for state in self._ask("container.list")[0]["containers"]]


@contextmanager
def node_through_executor(
    commands: PodmanCommands, data: Path, limits: PodmanLimits
) -> Generator[NodeThroughExecutor]:
    podman = PodmanProgram(commands, data)
    with (
        TemporaryDirectory(prefix="podman-") as folder,
        socket.socket(socket.AF_UNIX) as listening,
    ):
        address = f"{folder}/calls"
        listening.bind(address)
        listening.listen()
        Thread(target=podman.serve, args=(listening,), daemon=True).start()
        program = Path(folder) / "podman"
        text = _PROGRAM.format(python=sys.executable, address=address)
        program.write_text(text, encoding="utf-8")
        program.chmod(0o755)
        environment = {
            "PATH": f"{folder}{os.pathsep}{os.environ['PATH']}",
            "NIGHTDOKK_SESSION_CPUS": str(limits.cpus),
            "NIGHTDOKK_SESSION_MEMORY_MB": str(limits.memory_mb),
        }
        free = str(limits.min_free_bytes)
        executor = ExecutorProcess(
            data, "--min-free-bytes", free, node=NODE, environment=environment
        )
        try:
            yield NodeThroughExecutor(podman, executor)
        finally:
            executor.end()
