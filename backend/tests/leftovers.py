import os
import select
import signal
import subprocess
import sys
from collections.abc import Generator
from contextlib import contextmanager, suppress
from pathlib import Path
from time import monotonic
from uuid import uuid4

MARK = "NIGHTDOKK_TEST_RUN"
_ENDING_SECONDS = 5


@contextmanager
def watched(folder: Path) -> Generator[None]:
    token = uuid4().hex
    before = os.environ.get(MARK)
    search = subprocess.Popen(
        [sys.executable, "-I", __file__, str(folder), token],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
        cwd="/",
        env={name: value for name, value in os.environ.items() if name != MARK},
        start_new_session=True,
    )
    os.environ[MARK] = token
    came_from = Path.cwd()
    os.chdir(folder)
    try:
        yield
    finally:
        os.chdir(came_from)
        if before is None:
            del os.environ[MARK]
        else:
            os.environ[MARK] = before
        left, _ = search.communicate()
        assert search.returncode == 0, "The search for leftover processes failed"
        assert not left, f"The tests left processes running, now ended:\n{left}"


def _in_proc(folder: Path, mark: str) -> set[int]:
    found: set[int] = set()
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        with suppress(OSError):
            environment = (entry / "environ").read_bytes().split(b"\0")
            if mark.encode() in environment or Path(os.readlink(entry / "cwd")).is_relative_to(
                folder
            ):
                found.add(int(entry.name))
    return found


def _output(*command: str) -> list[str]:
    done = subprocess.run(command, capture_output=True, text=True, errors="replace", timeout=60)
    return done.stdout.splitlines()


def _in_lists(folder: Path, mark: str) -> set[int]:
    found: set[int] = set()
    process = 0
    for line in _output("/usr/sbin/lsof", "-nP", "-a", f"-u{os.getuid()}", "-dcwd", "-Fpn"):
        if line.startswith("p"):
            process = int(line[1:])
        elif line.startswith("n") and Path(line[1:]).is_relative_to(folder):
            found.add(process)
    for line in _output("/bin/ps", "-E", "-ww", "-x", "-o", "pid=,command="):
        if f" {mark}" in line:
            found.add(int(line.split()[0]))
    return found


def _ends_within(process: int, seconds: float) -> bool:
    try:
        if sys.platform == "linux":
            handle = os.pidfd_open(process)
            try:
                return bool(select.select([handle], [], [], seconds)[0])
            finally:
                os.close(handle)
        else:
            queue = select.kqueue()
            try:
                end = select.kevent(
                    process, select.KQ_FILTER_PROC, select.KQ_EV_ADD, select.KQ_NOTE_EXIT
                )
                return bool(queue.control([end], 1, seconds))
            finally:
                queue.close()
    except ProcessLookupError:
        return True


def _end(folder: Path, token: str) -> list[str]:
    find = {"linux": _in_proc}.get(sys.platform, _in_lists)
    ignored = {os.getpid(), os.getppid()}
    ended: dict[int, str] = {}
    deadline = monotonic() + _ENDING_SECONDS
    while found := find(folder, f"{MARK}={token}") - ignored - ended.keys():
        for process in found:
            if _ends_within(process, max(0, deadline - monotonic())):
                ignored.add(process)
                continue
            command = " ".join(_output("/bin/ps", "-ww", "-o", "command=", "-p", str(process)))
            with suppress(ProcessLookupError):
                os.kill(process, signal.SIGKILL)
                ended[process] = command
    return [f"{process} {command}" for process, command in ended.items()]


if __name__ == "__main__":
    sys.stdin.read()
    print("\n".join(_end(Path(sys.argv[1]).resolve(), sys.argv[2])), end="")
