import json
import sys
from collections.abc import Callable
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path

from nightdokk.adapters.providers.antigravity import AntigravityProvider
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.adapters.providers.codex import CodexProvider
from nightdokk.core.ports import ProviderPort
from nightdokk.core.provider_limits import LimitQuestion

FOLDER = Path(__file__).parent
FIXTURES = FOLDER.parents[1] / "backend" / "tests" / "fixtures" / "providers"
CLAUDE = ClaudeProvider("claude")
CODEX = CodexProvider("codex")
ANTIGRAVITY = AntigravityProvider("agy")


def _time(value: object) -> str:
    if not isinstance(value, datetime):
        raise TypeError(value)
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _events(provider: ProviderPort) -> Callable[[str], object]:
    return lambda line: [asdict(event) for event in provider.parse_stream_line(line)]


def _limits(question: LimitQuestion) -> Callable[[str], object]:
    def read(line: str) -> object:
        try:
            readings = question.read_answer(line)
        except RuntimeError as error:
            return {"error": str(error)}
        return None if readings is None else [asdict(reading) for reading in readings]

    return read


PARSERS: dict[str, tuple[Callable[[str], object], str | None]] = {
    "claude": (_events(CLAUDE), "claude"),
    "claude-limits": (_limits(CLAUDE.limit_question()), None),
    "codex": (_events(CODEX), "codex"),
    "codex-limits": (_limits(CODEX.limit_question()), None),
    "antigravity": (_events(ANTIGRAVITY), "antigravity"),
    "antigravity-limits": (_limits(ANTIGRAVITY.limit_question()), None),
}


def _written_by_hand(parser: str) -> list[str]:
    entries = json.loads((FOLDER / f"{parser}.lines.json").read_text(encoding="utf-8"))
    return [entry if isinstance(entry, str) else json.dumps(entry) for entry in entries]


def _sources(parser: str, fixtures: str | None) -> list[tuple[str, list[str]]]:
    found = sorted((FIXTURES / fixtures).glob("*.jsonl")) if fixtures else []
    recorded = [
        (f"{fixtures}/{path.name}", path.read_text(encoding="utf-8").removesuffix("\n").split("\n"))
        for path in found
    ]
    return [*recorded, (f"{parser}.lines.json", _written_by_hand(parser))]


def _recording(parser: str) -> str:
    read, fixtures = PARSERS[parser]
    rows: list[object] = []
    for fixture, lines in _sources(parser, fixtures):
        rows.append({"fixture": fixture, "parser": parser})
        rows += [{"line": line, "result": read(line)} for line in lines]
    return "".join(f"{json.dumps(row, default=_time)}\n" for row in rows)


def main(check: bool) -> int:
    stale = []
    for parser in PARSERS:
        target = FOLDER / f"{parser}.jsonl"
        text = _recording(parser)
        if not check:
            target.write_text(text, encoding="utf-8")
        elif not target.exists() or target.read_text(encoding="utf-8") != text:
            stale.append(target.name)
    written = {f"{parser}.jsonl" for parser in PARSERS}
    orphans = sorted(path.name for path in FOLDER.glob("*.jsonl") if path.name not in written)
    if stale:
        print(f"Out of date with the Python parsers: {', '.join(stale)}. Run npm run recordings.")
    if orphans:
        print(f"No parser writes these, so delete them: {', '.join(orphans)}.")
    return 1 if stale or orphans else 0


if __name__ == "__main__":
    sys.exit(main("--check" in sys.argv[1:]))
