import os
import signal
import subprocess
from contextlib import suppress
from pathlib import Path
from tempfile import TemporaryFile
from time import monotonic, sleep
from typing import IO

from nightdokk.core.ports import UpdateCommandError

_STATUS_SECONDS = 10
_START_SECONDS = 20
_LOOK_SECONDS = 0.05
_NO_UPDATE = "none"
_SETTINGS = ("NIGHTDOKK_PROJECT_DIR", "NIGHTDOKK_DB_PATH")


class NodeUpdateCommand:
    def __init__(self, node: Path | None, code: Path, project: Path, database: Path) -> None:
        self._node = node
        self._code = code
        self._places = dict(zip(_SETTINGS, (str(project), str(database)), strict=True))
        self.can_install = os.environ.get("NIGHTDOKK_UPDATES") != "off"
        self._under_way: subprocess.Popen[bytes] | None = None

    def status(self) -> str:
        if self._under_way is not None:
            self._under_way.poll()
        try:
            done = subprocess.run(
                self._command("--status"),
                cwd=self._code,
                env=self._environment(),
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                errors="replace",
                timeout=_STATUS_SECONDS,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise UpdateCommandError(f"npm run update -- --status did not work: {exc}") from exc
        if done.returncode != 0:
            raise UpdateCommandError(_last_line(done.stderr, done.returncode))
        return done.stdout

    def start(self, after: str | None) -> None:
        try:
            with TemporaryFile() as said, TemporaryFile() as problem:
                self._begin(self._command("--after", after or _NO_UPDATE), said, problem)
        except OSError as exc:
            raise UpdateCommandError(f"npm run update did not start: {exc}") from exc

    def _begin(self, command: tuple[str, ...], said: IO[bytes], problem: IO[bytes]) -> None:
        process = subprocess.Popen(
            command,
            cwd=self._code,
            env=self._environment(),
            stdin=subprocess.DEVNULL,
            stdout=said,
            stderr=problem,
            start_new_session=True,
        )
        self._under_way = process
        deadline = monotonic() + _START_SECONDS
        while True:
            code = process.poll()
            if _has_text(said):
                return
            if code is not None:
                raise UpdateCommandError(_last_line(_text(problem), code))
            if monotonic() >= deadline:
                _end(process)
                raise UpdateCommandError(f"it did not begin in {_START_SECONDS} seconds")
            sleep(_LOOK_SECONDS)

    def _command(self, *options: str) -> tuple[str, ...]:
        if self._node is None:
            raise UpdateCommandError("node was not found on PATH")
        return (str(self._node), "scripts/run.mjs", "update", "--here", *options)

    def _environment(self) -> dict[str, str]:
        return {**os.environ, **self._places, "NODE_NO_WARNINGS": "1"}


def _has_text(file: IO[bytes]) -> bool:
    return os.fstat(file.fileno()).st_size > 0


def _text(file: IO[bytes]) -> str:
    file.seek(0)
    return file.read().decode(errors="replace")


def _last_line(text: str, code: int) -> str:
    lines = text.strip().splitlines()
    return lines[-1] if lines else f"npm run update ended with exit code {code}"


def _end(process: subprocess.Popen[bytes]) -> None:
    with suppress(ProcessLookupError, PermissionError):
        os.killpg(process.pid, signal.SIGTERM)
