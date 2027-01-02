import logging
import os
import select
import subprocess
import threading
from collections.abc import Buffer, Callable, Generator, Iterator
from contextlib import suppress
from dataclasses import dataclass
from functools import partial
from io import BufferedReader, RawIOBase, TextIOWrapper
from math import inf
from pathlib import Path
from time import monotonic
from typing import IO, NamedTuple

from pydantic import TypeAdapter

from nightdokk.core.connection import StartRefusedError
from nightdokk.core.ports import NodeTimeoutError

ANSWER_SECONDS = 5
COMMAND_SECONDS = 30
TERMINATE_SECONDS = 5
_LOOK_SECONDS = 0.2
LONGEST_PIECE = 64 * 1024
_LONGEST_ANSWER = 1024 * 1024
_LONGER_LIMITS = {"create": 300, "start": 60}
_CGROUP_CONTROLLERS = frozenset({"cpu", "memory", "pids"})
_Controllers = TypeAdapter(list[str])
_HAS_SELINUX = Path("/sys/fs/selinux/enforce").exists()

type PodmanRunner = Callable[[tuple[str, ...]], str]


type Errors = int | IO[bytes]
type PodmanFollower = Callable[[tuple[str, ...], float | None, Errors], Iterator[str]]

WITH_OUTPUT = subprocess.STDOUT
DROPPED = subprocess.DEVNULL


type OnStop = Callable[[Callable[[], None]], None]
type PodmanConversation = Callable[
    [tuple[str, ...], tuple[str, ...], float, OnStop], Generator[str]
]

_logger = logging.getLogger(__name__)


def run_within(seconds: float, arguments: tuple[str, ...]) -> str:
    try:
        result = subprocess.run(
            arguments, check=False, capture_output=True, text=True, timeout=seconds
        )
    except subprocess.TimeoutExpired as exc:
        raise NodeTimeoutError from exc
    if result.returncode != 0:
        detail = (
            result.stderr.strip() or result.stdout.strip() or f"exit status {result.returncode}"
        )
        raise RuntimeError(f"Podman command failed ({' '.join(arguments)}): {detail}")
    return result.stdout


def _run(arguments: tuple[str, ...]) -> str:
    return run_within(_LONGER_LIMITS.get(arguments[1], COMMAND_SECONDS), arguments)


def answers_within(seconds: float, arguments: tuple[str, ...]) -> bool:
    try:
        result = subprocess.run(
            arguments,
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=seconds,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0


_answers = partial(answers_within, ANSWER_SECONDS)


def _exists(command: tuple[str, ...], seconds: float) -> bool | None:
    try:
        code = subprocess.run(command, check=False, capture_output=True, timeout=seconds).returncode
    except (OSError, subprocess.TimeoutExpired):
        return None
    return {0: True, 1: False}.get(code)


def image_exists(podman: str, image: str, seconds: float = ANSWER_SECONDS) -> bool | None:
    return _exists((podman, "image", "exists", image), seconds)


def container_exists(podman: str, container_id: str) -> bool | None:
    return _exists((podman, "container", "exists", container_id), ANSWER_SECONDS)


def never_stopped(_stop: Callable[[], None]) -> None:
    pass


def _type(lines: tuple[str, ...], into: IO[bytes]) -> None:
    try:
        into.write("".join(f"{line}\n" for line in lines).encode())
        into.flush()
    except BrokenPipeError:
        _logger.debug("The program ended before it read its input")


def _nothing() -> None:
    pass


class Talk(NamedTuple):
    typed: tuple[str, ...] = ()
    on_stop: OnStop = never_stopped
    longest: int = -1
    is_renewed_by_output: bool = True


_SILENT = Talk()


class _Patience:
    def __init__(self, seconds: float | None, give_up: Callable[[], None]) -> None:
        self._seconds = inf if seconds is None else seconds
        self._give_up = give_up
        self._lock = threading.Lock()
        self._is_over = False
        self._timer: threading.Timer | None = None
        self.renew()

    def renew(self) -> None:
        self._until = monotonic() + self._seconds

    def start(self) -> None:
        with self._lock:
            if self._is_over:
                return
            left = self._until - monotonic()
            if left <= 0:
                self._give_up()
            elif left < inf:
                self._timer = threading.Timer(left, self.start)
                self._timer.daemon = True
                try:
                    self._timer.start()
                except RuntimeError:
                    self._give_up()
                    raise

    def cancel(self) -> None:
        with self._lock:
            self._is_over = True
            if self._timer is not None:
                self._timer.cancel()


class _Outputs(RawIOBase):
    def __init__(
        self,
        process: subprocess.Popen[bytes],
        errors: Errors,
        on_read: Callable[[], None],
        is_over: Callable[[], bool],
    ) -> None:
        if process.stdout is None:
            raise RuntimeError("podman logs started without a pipe")
        self._stdout = process.stdout.fileno()
        self._open = {self._stdout}
        self._errors = errors
        if process.stderr is not None:
            self._open.add(process.stderr.fileno())
        self._on_read = on_read
        self._is_over = is_over

    def readable(self) -> bool:
        return True

    def readinto(self, buffer: Buffer, /) -> int:
        while self._open and not self._is_over():
            ready, _, _ = select.select(self._open, [], [], _LOOK_SECONDS)
            for errors in set(ready) - {self._stdout}:
                self._keep_errors(errors)
            if self._stdout in ready:
                if count := os.readv(self._stdout, [buffer]):
                    self._on_read()
                    return count
                self._open.remove(self._stdout)
        return 0

    def _keep_errors(self, pipe: int) -> None:
        if isinstance(self._errors, int):
            raise TypeError("The error output has no file")
        if piece := os.read(pipe, LONGEST_PIECE):
            self._on_read()
            self._errors.write(piece)
        else:
            self._errors.flush()
            self._open.remove(pipe)


def _end(process: subprocess.Popen[bytes], is_killed: bool) -> None:
    if is_killed and process.stdin is not None:
        with suppress(BrokenPipeError):
            process.stdin.close()
    if process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(TERMINATE_SECONDS)
    except subprocess.TimeoutExpired:
        process.kill()


def follow_within(
    arguments: tuple[str, ...],
    seconds: float | None,
    errors: Errors = subprocess.STDOUT,
    talk: Talk = _SILENT,
) -> Iterator[str]:
    expired, stopped = threading.Event(), threading.Event()
    with subprocess.Popen(
        arguments,
        stdin=subprocess.PIPE if talk.typed else None,
        stdout=subprocess.PIPE,
        stderr=errors if isinstance(errors, int) else subprocess.PIPE,
    ) as process:

        def give_up() -> None:
            expired.set()
            process.kill()

        def stop() -> None:
            stopped.set()
            process.kill()

        patience = _Patience(seconds, give_up)
        on_read = patience.renew if talk.is_renewed_by_output else _nothing
        outputs = _Outputs(process, errors, on_read, lambda: expired.is_set() or stopped.is_set())
        output = TextIOWrapper(BufferedReader(outputs), encoding="utf-8", errors="replace")
        try:
            talk.on_stop(stop)
            patience.start()
            if process.stdin is not None and not stopped.is_set():
                _type(talk.typed, process.stdin)
            yield from iter(partial(output.readline, talk.longest), "")
            status = process.wait()
            if expired.is_set():
                raise NodeTimeoutError
            if status and not stopped.is_set():
                raise subprocess.CalledProcessError(status, arguments)
        finally:
            patience.cancel()
            _end(process, stopped.is_set())


_read = partial(follow_within, talk=Talk(longest=LONGEST_PIECE))


def _converse(
    arguments: tuple[str, ...], typed: tuple[str, ...], seconds: float, on_stop: OnStop
) -> Generator[str]:
    yield from follow_within(
        arguments, seconds, talk=Talk(typed, on_stop, _LONGEST_ANSWER, is_renewed_by_output=False)
    )


@dataclass(frozen=True)
class PodmanCommands:
    run: PodmanRunner = _run
    follow: PodmanFollower = follow_within
    answers: Callable[[tuple[str, ...]], bool] = _answers
    read: PodmanFollower = _read
    converse: PodmanConversation = _converse
    selinux: bool = _HAS_SELINUX


class PodmanCli:
    def __init__(self, binary: str, commands: PodmanCommands) -> None:
        self._binary = binary
        self._commands = commands

    def invoke(self, *arguments: str) -> str:
        return self._commands.run((self._binary, *arguments))

    def follow(self, seconds: float, *arguments: str) -> Iterator[str]:
        return self._commands.follow((self._binary, *arguments), seconds, subprocess.STDOUT)

    def converse(
        self, seconds: float, typed: tuple[str, ...], on_stop: OnStop, *arguments: str
    ) -> Generator[str]:
        return self._commands.converse((self._binary, *arguments), typed, seconds, on_stop)

    def _invoke_for_launch(self, *arguments: str) -> str:
        try:
            return self.invoke(*arguments)
        except NodeTimeoutError:
            raise
        except RuntimeError as exc:
            self._require_cgroup_controllers(exc)
            raise

    def create(self, *arguments: str) -> str:
        return self._invoke_for_launch("create", *arguments).strip()

    def start_created(self, container_id: str) -> None:
        self._invoke_for_launch("start", "--", container_id)

    def start(self, *arguments: str, may_start: Callable[[], bool] = lambda: True) -> str:
        container_id = self.create(*arguments)
        if not may_start():
            raise StartRefusedError
        self.start_created(container_id)
        return container_id

    def _require_cgroup_controllers(self, cause: RuntimeError) -> None:
        raw = self.invoke("info", "--format", "{{json .Host.CgroupControllers}}")
        missing = sorted(_CGROUP_CONTROLLERS.difference(_Controllers.validate_json(raw)))
        if missing:
            raise RuntimeError(
                f"Rootless Podman cannot limit sessions: the cgroup controllers "
                f"{', '.join(missing)} are not delegated to your user. Run "
                "'sudo systemctl edit user@.service', add 'Delegate=cpu cpuset io memory pids' "
                "under [Service], then sign out and in again."
            ) from cause
