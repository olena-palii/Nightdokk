import os
import signal
import subprocess
import sys
from pathlib import Path

import pytest

from leftovers import watched

_WAITS = ["/bin/sh", "-c", "read line"]

_KILLED_RUN = """
import subprocess, sys
from pathlib import Path

sys.path.insert(0, sys.argv[1])
from leftovers import watched

with watched(Path(sys.argv[2])):
    subprocess.Popen(["/bin/sh", "-c", "echo started; read line < pipe"], start_new_session=True)
    sys.stdin.read()
"""


def test_a_process_left_in_the_folder_fails_the_run_and_is_ended(tmp_path: Path) -> None:
    left: list[subprocess.Popen[bytes]] = []

    with pytest.raises(AssertionError, match="read line"), watched(tmp_path):
        left.append(subprocess.Popen(_WAITS, stdin=subprocess.PIPE, start_new_session=True))

    assert left[0].wait(20) == -signal.SIGKILL


def test_a_marked_process_outside_the_folder_fails_the_run(tmp_path: Path) -> None:
    folder = tmp_path / "run"
    folder.mkdir()
    left: list[subprocess.Popen[bytes]] = []
    waits = [sys.executable, "-c", "import sys; print(flush=True); sys.stdin.read()"]

    with pytest.raises(AssertionError, match="print"), watched(folder):
        process = subprocess.Popen(waits, stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd="/")
        left.append(process)
        assert process.stdout is not None
        process.stdout.readline()

    assert left[0].wait(20) == -signal.SIGKILL


def test_a_process_of_another_run_is_left_alone(tmp_path: Path) -> None:
    folder, other = tmp_path / "run", tmp_path / "run-of-another-session"
    folder.mkdir()
    other.mkdir()

    with subprocess.Popen(_WAITS, stdin=subprocess.PIPE, cwd=other) as neighbour:
        with watched(folder):
            pass

        assert neighbour.poll() is None
        neighbour.communicate(b"\n", timeout=20)


def test_a_killed_run_leaves_no_process(tmp_path: Path) -> None:
    os.mkfifo(tmp_path / "pipe")
    tests = str(Path(__file__).parent)
    run = subprocess.Popen(
        [sys.executable, "-c", _KILLED_RUN, tests, str(tmp_path)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
    )
    assert run.stdin is not None
    assert run.stdout is not None
    assert run.stdout.readline() == b"started\n"

    run.kill()
    run.wait(20)

    output, _ = run.communicate(timeout=20)
    assert output == b""
