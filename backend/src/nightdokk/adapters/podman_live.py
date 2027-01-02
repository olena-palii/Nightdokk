import codecs
import os
import select
import subprocess
from collections.abc import Generator, Iterator
from concurrent.futures import Future, InvalidStateError
from contextlib import contextmanager, suppress
from functools import partial
from io import IncrementalNewlineDecoder, StringIO
from time import monotonic
from typing import NamedTuple

from nightdokk.adapters.podman_commands import COMMAND_SECONDS, OnStop, Output, never_stopped
from nightdokk.adapters.podman_running import RunningContainers
from nightdokk.core.ports import NodeTimeoutError

_CHUNK = 1024 * 1024
_MOST_UNCONFIRMED = 8 * _CHUNK


class _Pieces:
    def __init__(self, longest: int) -> None:
        self._longest = longest
        self._decoder = IncrementalNewlineDecoder(
            codecs.getincrementaldecoder("utf-8")("replace"), translate=True
        )
        self._unfinished = ""

    def whole(self, read: bytes) -> Iterator[str]:
        text = StringIO(self._unfinished + self._decoder.decode(read), newline="\n")
        self._unfinished = ""
        for piece in iter(partial(text.readline, self._longest), ""):
            if piece.endswith("\n") or len(piece) == self._longest:
                yield piece
            else:
                self._unfinished = piece


class _LiveReading:
    def __init__(
        self,
        live: subprocess.Popen[bytes],
        end: subprocess.Popen[bytes],
        running: RunningContainers,
    ) -> None:
        if live.stdout is None or end.stdout is None:
            raise RuntimeError("Podman started without a stdout pipe")
        self._live = live.stdout.fileno()
        self._end = end.stdout.fileno()
        self._running = running
        self.is_closed = False

    def _is_ready(self, seconds: float | None) -> bool:
        ready, _, _ = select.select([self._live, self._end], [], [], seconds)
        return self._live in ready and self._end not in ready

    def next_batch(self) -> bytes:
        batch = b""
        if not self._is_ready(None):
            return batch
        while True:
            chunk = os.read(self._live, _CHUNK)
            self.is_closed = not chunk
            if self.is_closed:
                break
            batch += chunk
            left = self._running.next_question_at - monotonic()
            if len(batch) >= _MOST_UNCONFIRMED or not self._is_ready(max(left, 0)):
                break
        return batch


class LiveCommands(NamedTuple):
    read_log: tuple[str, ...]
    wait_for_end: tuple[str, ...]
    container_id: str
    output: Output = Output.TOGETHER


class _Programs:
    def __init__(self) -> None:
        self._running: set[subprocess.Popen[bytes]] = set()
        self.stopped: Future[frozenset[str]] = Future()

    @contextmanager
    def run(
        self, command: tuple[str, ...], errors: int = subprocess.DEVNULL
    ) -> Generator[subprocess.Popen[bytes]]:
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=errors) as program:
            self._running.add(program)
            try:
                if self.stopped.done():
                    program.kill()
                yield program
            finally:
                program.kill()
                self._running.discard(program)

    def stop(self) -> None:
        with suppress(InvalidStateError):
            self.stopped.set_result(frozenset())
        for program in tuple(self._running):
            program.kill()


def _require_success(program: subprocess.Popen[bytes]) -> None:
    if program.wait(COMMAND_SECONDS):
        raise subprocess.CalledProcessError(program.returncode, program.args)


def read_while_running(
    commands: LiveCommands,
    running: RunningContainers,
    longest: int = -1,
    on_stop: OnStop = never_stopped,
) -> Iterator[str]:
    programs = _Programs()
    on_stop(programs.stop)

    errors = subprocess.STDOUT if commands.output is Output.TOGETHER else subprocess.DEVNULL
    try:
        with (
            programs.run(commands.read_log, errors) as live,
            programs.run(commands.wait_for_end) as end,
        ):
            reading, pieces = _LiveReading(live, end, running), _Pieces(longest)
            while (batch := reading.next_batch()) and running.includes(
                commands.container_id, programs.stopped
            ):
                yield from pieces.whole(batch)
            if reading.is_closed:
                _require_success(live)
            _require_success(end)
    except subprocess.TimeoutExpired as exc:
        raise NodeTimeoutError from exc
