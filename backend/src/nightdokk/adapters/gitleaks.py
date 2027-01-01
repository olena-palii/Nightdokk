import logging
from collections.abc import Callable, Iterable
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from typing import Annotated

from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from nightdokk.adapters.host import Completed
from nightdokk.core.ports import AddedText
from nightdokk.core.secret_search import FoundSecret


class _Leak(BaseModel):
    rule: Annotated[str, Field(alias="RuleID")]
    line: Annotated[int, Field(alias="StartLine", ge=1)]


_LEAKS = TypeAdapter(list[_Leak])
_TRY_AGAIN_SECONDS = 60
_HIDES_FILE_SIGNATURES = " " * 65536
_MUST_BE_FOUND = f"ghp_{sha256(b'nightdokk').hexdigest()[:36]}"
INSTALLER = Path("scripts/security/gitleaks.mjs")

_logger = logging.getLogger(__name__)

type _Run = Callable[[Callable[[], bool], tuple[str, ...]], Completed]


class Gitleaks:
    def __init__(self, run: _Run, installer: Path) -> None:
        self._start = run
        self._installer = installer
        self._program: Path | None = None

    def run(self, stopped: Event) -> None:
        reported = False
        while not stopped.is_set():
            done = self._start(stopped.is_set, ("node", str(self._installer), "install"))
            if done.exit_code == 0:
                self._program = Path(done.stdout.strip())
                return
            if not reported and not stopped.is_set():
                _logger.warning("gitleaks could not be installed: %s", done.stderr.strip())
            reported = True
            stopped.wait(_TRY_AGAIN_SECONDS)

    def is_ready(self) -> bool:
        return self._program is not None and self._program.is_file()

    def find(self, texts: Iterable[AddedText]) -> list[FoundSecret]:
        lines = [_HIDES_FILE_SIGNATURES]
        places = [""]
        for added in texts:
            of_text = added.text.split("\n")
            lines.extend(of_text)
            places.extend([added.where] * len(of_text))
        lines.append(_MUST_BE_FOUND)
        with TemporaryDirectory(prefix="nightdokk-secrets-") as directory:
            text, report = Path(directory) / "text", Path(directory) / "report.json"
            text.write_text("\n".join(lines), encoding="utf-8", errors="replace", newline="\n")
            leaks = self._search(text, report)
        if len(lines) not in {leak.line for leak in leaks}:
            raise RuntimeError("The search for secrets skipped the texts")
        return [
            FoundSecret(leak.rule, places[leak.line - 1])
            for leak in leaks
            if leak.line < len(lines)
        ]

    def _search(self, text: Path, report: Path) -> list[_Leak]:
        done = self._start(
            lambda: False,
            (
                str(self._program),
                "dir",
                str(text),
                "--no-banner",
                "--redact",
                "--ignore-gitleaks-allow",
                "--gitleaks-ignore-path",
                str(text.parent),
                "--exit-code",
                "0",
                "--report-format",
                "json",
                "--report-path",
                str(report),
            ),
        )
        if done.exit_code != 0:
            raise RuntimeError(f"The search for secrets did not work: {done.stderr.strip()}")
        try:
            return _LEAKS.validate_json(report.read_bytes())
        except (OSError, ValidationError) as exc:
            raise RuntimeError("The search for secrets gave no readable report") from exc
