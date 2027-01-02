import logging
import subprocess
import threading
from collections.abc import Callable, Generator, Iterator
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import IO

from pydantic import TypeAdapter

from nightdokk.core.connection import StartRefusedError
from nightdokk.core.ports import NodeTimeoutError

ANSWER_SECONDS = 5
COMMAND_SECONDS = 30
TERMINATE_SECONDS = 5
LONGEST_PIECE = 64 * 1024
_LONGEST_ANSWER = 1024 * 1024
_LONGER_LIMITS = {"create": 300, "start": 60}
_CGROUP_CONTROLLERS = frozenset({"cpu", "memory", "pids"})
_Controllers = TypeAdapter(list[str])
_HAS_SELINUX = Path("/sys/fs/selinux/enforce").exists()

type PodmanRunner = Callable[[tuple[str, ...]], str]
type PodmanFollower = Callable[[tuple[str, ...], float | None], Iterator[str]]
type PodmanConversation = Callable[[tuple[str, ...], tuple[str, ...], float], Generator[str]]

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


def image_exists(podman: str, image: str, seconds: float = ANSWER_SECONDS) -> bool | None:
    try:
        code = subprocess.run(
            (podman, "image", "exists", image), check=False, capture_output=True, timeout=seconds
        ).returncode
    except (OSError, subprocess.TimeoutExpired):
        return None
    return {0: True, 1: False}.get(code)


def _type(lines: tuple[str, ...], into: IO[str]) -> None:
    try:
        into.write("".join(f"{line}\n" for line in lines))
        into.flush()
    except BrokenPipeError:
        _logger.debug("The program ended before it read its input")


def end_program(process: subprocess.Popen[str]) -> None:
    process.terminate()
    kill = threading.Timer(TERMINATE_SECONDS, process.kill)
    kill.daemon = True
    try:
        kill.start()
    except RuntimeError:
        process.kill()


def _nothing_to_note(_process: subprocess.Popen[str]) -> None:
    pass


@dataclass(frozen=True)
class Following:
    longest: int = -1
    typed: tuple[str, ...] = ()
    note_start: Callable[[subprocess.Popen[str]], None] = _nothing_to_note


_WHOLE_LINES = Following()


def follow_within(
    arguments: tuple[str, ...], seconds: float | None, how: Following = _WHOLE_LINES
) -> Iterator[str]:
    expired = threading.Event()
    with subprocess.Popen(
        arguments,
        stdin=subprocess.PIPE if how.typed else None,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
    ) as process:
        if process.stdout is None:
            raise RuntimeError("podman logs started without a stdout pipe")

        def give_up() -> None:
            expired.set()
            process.kill()

        timer = None if seconds is None else threading.Timer(seconds, give_up)
        try:
            if timer is not None:
                timer.start()
            how.note_start(process)
            if process.stdin is not None:
                _type(how.typed, process.stdin)
            yield from iter(partial(process.stdout.readline, how.longest), "")
            status = process.wait()
            if expired.is_set():
                raise NodeTimeoutError
            if status:
                raise subprocess.CalledProcessError(status, arguments)
        finally:
            if timer is not None:
                timer.cancel()
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(TERMINATE_SECONDS)
                except subprocess.TimeoutExpired:
                    process.kill()


_read = partial(follow_within, how=Following(longest=LONGEST_PIECE))


def _converse(arguments: tuple[str, ...], typed: tuple[str, ...], seconds: float) -> Generator[str]:
    yield from follow_within(arguments, seconds, Following(_LONGEST_ANSWER, typed))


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
        return self._commands.follow((self._binary, *arguments), seconds)

    def converse(self, seconds: float, typed: tuple[str, ...], *arguments: str) -> Generator[str]:
        return self._commands.converse((self._binary, *arguments), typed, seconds)

    def start(self, *arguments: str, may_start: Callable[[], bool] = lambda: True) -> str:
        try:
            container_id = self.invoke("create", *arguments).strip()
            if not may_start():
                raise StartRefusedError
            self.invoke("start", "--", container_id)
            return container_id
        except NodeTimeoutError:
            raise
        except RuntimeError as exc:
            self._require_cgroup_controllers(exc)
            raise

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
