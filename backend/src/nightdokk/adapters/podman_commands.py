import subprocess
import threading
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from functools import partial

from nightdokk.core.ports import NodeTimeoutError

ANSWER_SECONDS = 5
COMMAND_SECONDS = 30
TERMINATE_SECONDS = 5
_LONGEST_PIECE = 64 * 1024
_LONGER_LIMITS = {"create": 300, "start": 60}

type PodmanRunner = Callable[[tuple[str, ...]], str]
type PodmanFollower = Callable[[tuple[str, ...], float | None], Iterator[str]]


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


def follow_within(
    arguments: tuple[str, ...], seconds: float | None, longest: int = -1
) -> Iterator[str]:
    expired = threading.Event()
    with subprocess.Popen(
        arguments, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8"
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
            yield from iter(partial(process.stdout.readline, longest), "")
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


_read = partial(follow_within, longest=_LONGEST_PIECE)


@dataclass(frozen=True)
class PodmanCommands:
    run: PodmanRunner = _run
    follow: PodmanFollower = follow_within
    answers: Callable[[tuple[str, ...]], bool] = _answers
    read: PodmanFollower = _read
