from collections.abc import Iterator
from tempfile import TemporaryFile

from nightdokk.adapters.podman_commands import COMMAND_SECONDS, PodmanCommands


class PodmanLogs:
    def __init__(self, binary: str, commands: PodmanCommands) -> None:
        self._binary = binary
        self._commands = commands

    def stream(self, container_id: str) -> Iterator[str]:
        return self._commands.follow((self._binary, "logs", "--follow", "--", container_id), None)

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
