import socket
import subprocess
from dataclasses import dataclass
from pathlib import Path

_TIMEOUT_SECONDS = 120


@dataclass(frozen=True)
class Completed:
    exit_code: int
    stdout: str
    stderr: str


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

    def is_listening(self, port: int) -> bool:
        return any(_accepts(address, port) for address in ("127.0.0.1", "::1"))


def _accepts(address: str, port: int) -> bool:
    try:
        with socket.create_connection((address, port), timeout=1):
            return True
    except OSError:
        return False
