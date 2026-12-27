import subprocess
from pathlib import Path
from select import select
from tempfile import TemporaryFile
from threading import Thread

from nightdokk.core.ports import UpdateCommandError

_SECONDS = 20


class NodeUpdateCommand:
    def __init__(self, code: Path, node: str = "node") -> None:
        self._code = code
        self._command = (node, "scripts/run.mjs", "update", "--here")

    def status(self) -> str:
        try:
            return subprocess.run(
                [*self._command, "--status"],
                cwd=self._code,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=_SECONDS,
                check=True,
            ).stdout
        except (OSError, subprocess.SubprocessError) as exc:
            raise UpdateCommandError(f"The state of the update cannot be read: {exc}") from exc

    def start(self) -> str | None:
        try:
            with TemporaryFile() as problem:
                process = subprocess.Popen(
                    self._command,
                    cwd=self._code,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE,
                    stderr=problem,
                    start_new_session=True,
                )
                Thread(target=process.wait, daemon=True).start()
                if _has_begun(process):
                    return None
                problem.seek(0)
                return problem.read().decode(errors="replace").strip() or "The update did not begin"
        except OSError as exc:
            raise UpdateCommandError(f"npm run update did not start: {exc}") from exc


def _has_begun(process: subprocess.Popen[bytes]) -> bool:
    if process.stdout is None:
        return False
    with process.stdout as said:
        ready, _, _ = select([said], [], [], _SECONDS)
        return bool(ready and said.readline())
