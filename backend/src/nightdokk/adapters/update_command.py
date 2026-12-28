import json
import os
import subprocess
from pathlib import Path
from select import select
from tempfile import TemporaryFile
from threading import Thread

from nightdokk.core.ports import UpdateCommandError

_SECONDS = 20


def start_scripts(code: Path) -> list[str]:
    files = code / "scripts" / "updates" / "start-files.json"
    return json.loads(files.read_text(encoding="utf-8"))


class NodeUpdateCommand:
    def __init__(self, code: Path, node: str = "node") -> None:
        self._code = code
        self._command = (node, "scripts/run.mjs", "update", "--here")

    def status(self) -> str:
        try:
            with TemporaryFile("w+", encoding="utf-8") as said:
                subprocess.run(
                    [*self._command, "--status"],
                    cwd=self._code,
                    stdin=subprocess.DEVNULL,
                    stdout=said,
                    stderr=subprocess.DEVNULL,
                    timeout=_SECONDS,
                    check=True,
                )
                said.seek(0)
                return said.read()
        except (OSError, subprocess.SubprocessError) as exc:
            raise UpdateCommandError(f"The state of the update cannot be read: {exc}") from exc

    def start(self, running: str) -> str | None:
        try:
            with TemporaryFile() as problem:
                process = subprocess.Popen(
                    [*self._command, "--running", running],
                    cwd=self._code,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE,
                    stderr=problem,
                    env={**os.environ, "NODE_NO_WARNINGS": "1"},
                    start_new_session=True,
                )
                Thread(target=process.wait, daemon=True).start()
                said = _first_line(process)
                if said:
                    return None
                if said is None:
                    raise UpdateCommandError(
                        f"npm run update is silent for {_SECONDS} seconds. It may still begin"
                    )
                problem.seek(0)
                return problem.read().decode(errors="replace").strip() or "The update did not begin"
        except OSError as exc:
            raise UpdateCommandError(f"npm run update did not start: {exc}") from exc


def _first_line(process: subprocess.Popen[bytes]) -> bytes | None:
    if process.stdout is None:
        return None
    with process.stdout as said:
        ready, _, _ = select([said], [], [], _SECONDS)
        return said.readline() if ready else None
