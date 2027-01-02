import hashlib
from collections.abc import Callable, Iterator
from functools import partial
from tempfile import TemporaryFile

from nightdokk.adapters.podman_commands import (
    COMMAND_SECONDS,
    Output,
    PodmanCommands,
    PodmanFollower,
)
from nightdokk.adapters.podman_live import LiveCommands

type LiveReader = Callable[[LiveCommands], Iterator[str]]

_OUTPUTS_LABEL = "nightdokk.outputs"
LOG_OPTIONS = ("--log-driver", "k8s-file")
OUTPUTS_APART = ("--label", f"{_OUTPUTS_LABEL}=apart")


class LogDiffersError(RuntimeError):
    def __init__(self, container_id: str) -> None:
        super().__init__(
            f"The log of container {container_id} is not the same as what was read from it before"
        )


class _Read:
    def __init__(self) -> None:
        self.count = 0
        self._digest = hashlib.sha256()

    def add(self, piece: str) -> None:
        self.count += 1
        self._digest.update(piece.encode())

    def is_same(self, other: "_Read") -> bool:
        return self._digest.digest() == other._digest.digest()


def _one_after_the_other(stdout: Iterator[str], stderr: Iterator[str]) -> Iterator[str]:
    last = ""
    for piece in stdout:
        if last:
            yield last
        last = piece
    for piece in stderr:
        if last:
            yield last if last.endswith("\n") else f"{last}\n"
            last = ""
        yield piece
    if last:
        yield last


class PodmanLogs:
    def __init__(
        self,
        binary: str,
        commands: PodmanCommands,
        live: LiveReader,
        longest: int = -1,
    ) -> None:
        self._binary = binary
        self._commands = commands
        self._live = live
        self._longest = longest

    def stream(self, container_id: str, after: int = 0) -> Iterator[str]:
        is_apart = self._is_apart(container_id, self._commands.follow)
        commands = LiveCommands(
            read_log=(self._binary, "logs", "--follow", "--", container_id),
            wait_for_end=(self._binary, "wait", "--", container_id),
            container_id=container_id,
            output=Output.STDOUT if is_apart else Output.TOGETHER,
        )
        live = _Read()
        for piece in self._live(commands):
            live.add(piece)
            if live.count > after:
                yield piece
        again = _Read()
        with TemporaryFile("w+", encoding="utf-8", newline="") as rest:
            for piece in self._whole(container_id, self._commands.follow, is_apart=is_apart):
                again.add(piece)
                if again.count == live.count and not again.is_same(live):
                    raise LogDiffersError(container_id)
                if again.count > max(live.count, after):
                    rest.write(piece)
            if again.count < max(live.count, after):
                raise LogDiffersError(container_id)
            rest.seek(0)
            yield from iter(partial(rest.readline, self._longest), "")

    def read_ended(self, container_id: str, max_bytes: int) -> Iterator[str]:
        is_apart = self._is_apart(container_id, self._commands.read)
        with TemporaryFile() as whole_log:
            size = 0
            for piece in self._whole(container_id, self._commands.read, is_apart=is_apart):
                encoded = piece.encode()
                if size <= max_bytes:
                    whole_log.write(encoded[: max_bytes + 1 - size])
                size += len(encoded)
            whole_log.seek(0)
            for copied in whole_log:
                yield copied.decode(errors="replace")

    def _is_apart(self, container_id: str, follow: PodmanFollower) -> bool:
        label = f'{{{{index .Config.Labels "{_OUTPUTS_LABEL}"}}}}'
        question = ("container", "inspect", "--format", label, "--", container_id)
        answer = follow((self._binary, *question), COMMAND_SECONDS, Output.STDOUT)
        return "".join(answer).strip() == "apart"

    def _whole(self, container_id: str, follow: PodmanFollower, *, is_apart: bool) -> Iterator[str]:
        command = (self._binary, "logs", "--", container_id)
        if not is_apart:
            return follow(command, COMMAND_SECONDS, Output.TOGETHER)
        return _one_after_the_other(
            follow(command, COMMAND_SECONDS, Output.STDOUT),
            follow(command, COMMAND_SECONDS, Output.STDERR),
        )
