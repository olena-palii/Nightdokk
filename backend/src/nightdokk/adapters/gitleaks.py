import logging
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from hashlib import sha256
from itertools import groupby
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
    line: Annotated[int, Field(alias="StartLine", ge=0)]
    file: Annotated[str, Field(alias="File")]

    @property
    def piece(self) -> int:
        return int(Path(self.file).parent.name)


_LEAKS = TypeAdapter(list[_Leak])
_TRY_AGAIN_SECONDS = 60
_HIDES_FILE_SIGNATURES = b" " * 36_000
_PIECE = 48_000
_OVERLAP = 12_000
_MUST_BE_FOUND = f"ghp_{sha256(b'nightdokk').hexdigest()[:36]}"
_DEFAULT_RULES = "[extend]\nuseDefault = true\n"
_ENDS_THE_TEXT = b"#"
_HIDDEN = "a file with a secret in its name"
SEARCH_FOLDER = "nightdokk-secrets-"
INSTALLER = Path("scripts/security/gitleaks.mjs")

_logger = logging.getLogger(__name__)

type _Run = Callable[[Callable[[], bool], tuple[str, ...]], Completed]


def _never() -> bool:
    return False


def _refuse_if(is_stopped: Callable[[], bool]) -> None:
    if is_stopped():
        raise RuntimeError("The search for secrets was stopped")


@dataclass(frozen=True)
class _Piece:
    lines: list[AddedText]
    skipped_lines: int
    content: bytes
    file_name: str | None

    def text_at(self, line: int) -> AddedText:
        index = self.skipped_lines + max(line - 2, 0)
        return self.lines[min(index, len(self.lines) - 1)]

    @property
    def proof_line(self) -> int | None:
        return None if self.file_name else self.content.count(b"\n") + 4

    def write(self, folder: Path) -> None:
        folder.mkdir(parents=True)
        parts = [_HIDES_FILE_SIGNATURES, self.content]
        if self.proof_line:
            parts += [_ENDS_THE_TEXT, _MUST_BE_FOUND.encode()]
        (folder / (self.file_name or "text")).write_bytes(b"\n".join(parts))


def _pieces(texts: list[AddedText], file_name: str | None = None) -> Iterator[_Piece]:
    lines = [added for added in texts for _ in added.text.split("\n")]
    content = "\n".join(added.text for added in texts).encode(errors="replace")
    for start in range(0, max(len(content) - _OVERLAP, 1), _PIECE - _OVERLAP):
        skipped = content.count(b"\n", 0, start)
        yield _Piece(lines, skipped, content[start : start + _PIECE], file_name)


def _file_name(path: str) -> str:
    name = path.rsplit("/", 1)[-1].encode(errors="replace")[-200:].decode(errors="ignore")
    return "_" if name in {"", ".", ".."} else name


def _all_pieces(texts: list[AddedText]) -> Iterator[_Piece]:
    yield from _pieces(texts)
    for path, of_file in groupby(texts, key=lambda added: added.path):
        if path is not None:
            yield from _pieces(list(of_file), _file_name(path))


def _secrets(found: list[tuple[_Leak, _Piece]]) -> list[FoundSecret]:
    places = [(leak.rule, piece.text_at(leak.line), piece.file_name) for leak, piece in found]
    secret_names = {
        text.path for _, text, file_name in places if file_name is None and text.text == text.path
    }

    def shown(text: AddedText) -> str:
        hides = text.path is not None and text.path in secret_names
        return text.where.replace(text.path or "", _HIDDEN) if hides else text.where

    return list(dict.fromkeys(FoundSecret(rule, shown(text)) for rule, text, _ in places))


class Gitleaks:
    def __init__(self, run: _Run, installer: Path, folder: Path | None = None) -> None:
        self._start = run
        self._installer = installer
        self._folder = folder
        self._program: Path | None = None

    def run(self, stopped: Event) -> None:
        reported = False
        while not stopped.is_set():
            if not self.is_ready():
                done = self._start(stopped.is_set, ("node", str(self._installer), "install"))
                if done.exit_code == 0:
                    self._program = Path(done.stdout.strip())
                elif not reported and not stopped.is_set():
                    _logger.warning("gitleaks could not be installed: %s", done.stderr.strip())
                reported = done.exit_code != 0
            stopped.wait(_TRY_AGAIN_SECONDS)

    def is_ready(self) -> bool:
        return self._program is not None and self._program.is_file()

    def find(
        self, texts: Iterable[AddedText], is_stopped: Callable[[], bool] = _never
    ) -> list[FoundSecret]:
        pieces: list[_Piece] = []
        for piece in _all_pieces(list(texts)):
            _refuse_if(is_stopped)
            pieces.append(piece)
        with TemporaryDirectory(prefix=SEARCH_FOLDER, dir=self._folder) as directory:
            for number, piece in enumerate(pieces):
                _refuse_if(is_stopped)
                piece.write(Path(directory) / "texts" / str(number))
            leaks = self._search(Path(directory), is_stopped)
        places = {(leak.piece, leak.line) for leak in leaks}
        for number, piece in enumerate(pieces):
            if piece.proof_line and (number, piece.proof_line) not in places:
                raise RuntimeError("The search for secrets skipped the texts")
        leaks.sort(key=lambda leak: (leak.piece, leak.line))
        found = [(leak, pieces[leak.piece]) for leak in leaks]
        return _secrets([(leak, piece) for leak, piece in found if leak.line != piece.proof_line])

    def _search(self, directory: Path, is_stopped: Callable[[], bool]) -> list[_Leak]:
        rules, report = directory / "rules.toml", directory / "report.json"
        rules.write_text(_DEFAULT_RULES, encoding="utf-8")
        done = self._start(
            is_stopped,
            (
                str(self._program),
                "dir",
                str(directory / "texts"),
                "--no-banner",
                "--redact",
                "--ignore-gitleaks-allow",
                "--gitleaks-ignore-path",
                str(directory),
                "--config",
                str(rules),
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
