from collections.abc import Callable, Iterator
from functools import partial
from tempfile import TemporaryFile

from nightdokk.adapters.podman_commands import COMMAND_SECONDS, PodmanCommands
from nightdokk.adapters.podman_live import LiveCommands, read_while_running

type LiveReader = Callable[[LiveCommands], Iterator[str]]

LOG_OPTIONS = ("--log-driver", "k8s-file")


class LinesLostError(RuntimeError):
    def __init__(self, container_id: str, found: int, read: int) -> None:
        super().__init__(
            f"The log of container {container_id} has {found} lines, "
            f"but {read} lines were read from it before"
        )


class PodmanLogs:
    def __init__(
        self,
        binary: str,
        commands: PodmanCommands,
        live: LiveReader = read_while_running,
        longest: int = -1,
    ) -> None:
        self._binary = binary
        self._commands = commands
        self._live = live
        self._longest = longest

    def stream(self, container_id: str, after: int = 0) -> Iterator[str]:
        running = ("container", "inspect", "--format", "{{.State.Running}}")
        commands = LiveCommands(
            read_log=(self._binary, "logs", "--follow", "--", container_id),
            wait_for_end=(self._binary, "wait", "--", container_id),
            is_running=(self._binary, *running, "--", container_id),
        )
        read = 0
        for piece in self._live(commands):
            read += 1
            if read > after:
                yield piece
        yield from self._rest(container_id, max(read, after))

    def _rest(self, container_id: str, read: int) -> Iterator[str]:
        command = (self._binary, "logs", "--", container_id)
        found = 0
        with TemporaryFile("w+", encoding="utf-8", newline="") as rest:
            for piece in self._commands.follow(command, COMMAND_SECONDS):
                found += 1
                if found > read:
                    rest.write(piece)
            if found < read:
                raise LinesLostError(container_id, found, read)
            rest.seek(0)
            yield from iter(partial(rest.readline, self._longest), "")

    def read_ended(self, container_id: str, max_bytes: int) -> Iterator[str]:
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
