import logging
import os
import signal
import socket
import subprocess
from collections.abc import Callable
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from time import monotonic

_TIMEOUT_SECONDS = 120
_LOOK_SECONDS = 0.1
_CAFFEINATE = ("/usr/bin/caffeinate", "-i", "-w")

_logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Completed:
    exit_code: int
    stdout: str
    stderr: str


def _signal_group(group: int) -> None:
    with suppress(ProcessLookupError, PermissionError):
        os.killpg(group, signal.SIGKILL)


def kill_group[T: (str, bytes)](process: subprocess.Popen[T]) -> None:
    _signal_group(process.pid)
    process.wait()
    _signal_group(process.pid)


class LocalHost:
    def run(self, arguments: tuple[str, ...]) -> Completed:
        if Path(arguments[0]).name == "git" and arguments[1:] != ("--version",):
            raise ValueError("Run git through the git adapter, not LocalHost")
        try:
            done = subprocess.run(
                arguments,
                check=False,
                capture_output=True,
                text=True,
                errors="replace",
                timeout=_TIMEOUT_SECONDS,
            )
        except FileNotFoundError:
            return Completed(127, "", f"{arguments[0]} is not installed")
        except subprocess.TimeoutExpired:
            return Completed(124, "", f"no answer in {_TIMEOUT_SECONDS} seconds")
        return Completed(done.returncode, done.stdout, done.stderr)

    def run_until(self, stopped: Callable[[], bool], arguments: tuple[str, ...]) -> Completed:
        try:
            process = subprocess.Popen(
                arguments,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                start_new_session=True,
            )
        except FileNotFoundError:
            return Completed(127, "", f"{arguments[0]} is not installed")
        try:
            return _completed(process, stopped)
        finally:
            _end_with_children(process)

    def is_listening(self, port: int) -> bool:
        return any(_accepts(address, port) for address in ("127.0.0.1", "::1"))


class SleepGuard:
    def __init__(self, platform: str) -> None:
        self._works = platform == "darwin"
        self._holder: subprocess.Popen[bytes] | None = None
        self._reported = False

    def hold(self, awake: bool) -> None:
        if not awake:
            self._release()
        elif self._works and not self._holds():
            self._take()

    def _holds(self) -> bool:
        return self._holder is not None and self._holder.poll() is None

    def _take(self) -> None:
        try:
            self._holder = subprocess.Popen(
                (*_CAFFEINATE, str(os.getpid())), stdin=subprocess.DEVNULL
            )
        except OSError:
            if not self._reported:
                _logger.exception("The computer may fall asleep while agents work")
            self._reported = True
        else:
            self._reported = False

    def _release(self) -> None:
        if self._holder is not None:
            self._holder.kill()
            self._holder.wait()
            self._holder = None


def _completed(process: subprocess.Popen[str], stopped: Callable[[], bool]) -> Completed:
    deadline = monotonic() + _TIMEOUT_SECONDS
    while not stopped():
        with suppress(subprocess.TimeoutExpired):
            stdout, stderr = process.communicate(timeout=_LOOK_SECONDS)
            if stopped():
                break
            return Completed(process.returncode, stdout, stderr)
        if monotonic() >= deadline:
            return Completed(124, "", f"no answer in {_TIMEOUT_SECONDS} seconds")
    return Completed(130, "", "Nightdokk is stopping")


def _end_with_children(process: subprocess.Popen[str]) -> None:
    if process.returncode is None:
        kill_group(process)
        process.communicate()


def _accepts(address: str, port: int) -> bool:
    try:
        with socket.create_connection((address, port), timeout=1):
            return True
    except OSError:
        return False
