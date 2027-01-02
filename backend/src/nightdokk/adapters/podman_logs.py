from array import array
from collections.abc import Callable, Iterator
from functools import partial
from io import TextIOWrapper
from tempfile import TemporaryFile
from typing import IO

from nightdokk.adapters.podman_commands import (
    COMMAND_SECONDS,
    DROPPED,
    LONGEST_PIECE,
    WITH_OUTPUT,
    PodmanCommands,
    PodmanFollower,
)
from nightdokk.adapters.podman_live import LiveCommands

type LiveReader = Callable[[LiveCommands], Iterator[str]]

_OUTPUTS_LABEL = "nightdokk.outputs"
LOG_OPTIONS = ("--log-driver", "k8s-file")
OUTPUTS_APART = ("--label", f"{_OUTPUTS_LABEL}=apart")


class LogDiffersError(RuntimeError):
    def __init__(self, container_id: str, line: int) -> None:
        super().__init__(
            f"The log of container {container_id} is not the same as what was read from it before, "
            f"first in line {line}"
        )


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


def _lines_of(file: IO[bytes], longest: int) -> Iterator[str]:
    file.seek(0)
    text = TextIOWrapper(file, encoding="utf-8", errors="replace")
    yield from iter(partial(text.readline, longest), "")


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
            errors=DROPPED if is_apart else WITH_OUTPUT,
        )
        live = array("q")
        for piece in self._live(commands):
            live.append(hash(piece))
            if len(live) > after:
                yield piece
        read, line = max(len(live), after), 0
        with TemporaryFile("w+", encoding="utf-8", newline="") as rest:
            whole = self._whole(
                container_id, self._commands.follow, self._longest, is_apart=is_apart
            )
            for line, piece in enumerate(whole, 1):
                if line <= len(live) and live[line - 1] != hash(piece):
                    raise LogDiffersError(container_id, line)
                if line > read:
                    rest.write(piece)
            if line < read:
                raise LogDiffersError(container_id, line + 1)
            rest.seek(0)
            yield from iter(partial(rest.readline, self._longest), "")

    def read_ended(self, container_id: str, max_bytes: int) -> Iterator[str]:
        is_apart = self._is_apart(container_id, self._commands.read)
        with TemporaryFile() as whole_log:
            size = 0
            for piece in self._whole(
                container_id, self._commands.read, LONGEST_PIECE, is_apart=is_apart
            ):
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
        answer = follow((self._binary, *question), COMMAND_SECONDS, DROPPED)
        return "".join(answer).strip() == "apart"

    def _whole(
        self, container_id: str, follow: PodmanFollower, longest: int, *, is_apart: bool
    ) -> Iterator[str]:
        command = (self._binary, "logs", "--", container_id)
        if not is_apart:
            yield from follow(command, COMMAND_SECONDS, WITH_OUTPUT)
            return
        with TemporaryFile() as errors:
            stdout = follow(command, COMMAND_SECONDS, errors)
            yield from _one_after_the_other(stdout, _lines_of(errors, longest))
