import os
import signal
import subprocess
from contextlib import suppress


def _signal_group(group: int) -> None:
    with suppress(ProcessLookupError, PermissionError):
        os.killpg(group, signal.SIGKILL)


def kill_group[T: (str, bytes)](process: subprocess.Popen[T]) -> None:
    _signal_group(process.pid)
    process.wait()
    _signal_group(process.pid)
