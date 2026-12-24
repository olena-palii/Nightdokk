import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path

ENV_VAR = "NIGHTDOKK_FORBIDDEN_PHRASES"
DEFAULT_PATH = "~/.config/nightdokk/forbidden-phrases.txt"

MESSAGE_ENV = "NIGHTDOKK_FORBIDDEN_MESSAGE"
DEFAULT_MESSAGE_PATH = "~/.config/nightdokk/forbidden-message.txt"
FALLBACK_MESSAGE = (
    "This phrase is on your local list of forbidden mentions. Rewrite the text without it."
)

_WORD = re.compile(r"[^\W_]+")
_HUNK = re.compile(r"^@@ -\S+ \+(\d+)")


@dataclass(frozen=True, slots=True)
class Finding:
    phrase: str
    where: str


@dataclass(frozen=True, slots=True)
class Mention:
    phrase: str
    line: int


def list_path(env: Mapping[str, str]) -> Path:
    return Path(env.get(ENV_VAR) or DEFAULT_PATH).expanduser()


def message_path(env: Mapping[str, str]) -> Path:
    return Path(env.get(MESSAGE_ENV) or DEFAULT_MESSAGE_PATH).expanduser()


def load_message(env: Mapping[str, str]) -> str:
    path = message_path(env)
    if not path.is_file():
        return FALLBACK_MESSAGE
    return path.read_text(encoding="utf-8").strip() or FALLBACK_MESSAGE


def parse_phrases(text: str) -> tuple[str, ...]:
    lines = (line.strip() for line in text.splitlines())
    return tuple(line for line in lines if line and not line.startswith("#"))


def _pattern(phrase: str) -> re.Pattern[str] | None:
    words = _WORD.findall(phrase)
    if not words:
        return None
    body = r"[\s_-]*".join(re.escape(word) for word in words)
    return re.compile(rf"(?<![^\W_]){body}(?![^\W_])", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class ForbiddenPhrases:
    rules: tuple[tuple[str, re.Pattern[str]], ...]

    @classmethod
    def of(cls, phrases: Iterable[str]) -> "ForbiddenPhrases":
        rules = ((phrase, _pattern(phrase)) for phrase in phrases)
        return cls(tuple((phrase, pattern) for phrase, pattern in rules if pattern is not None))

    @classmethod
    def load(cls, env: Mapping[str, str]) -> "ForbiddenPhrases":
        path = list_path(env)
        if not path.is_file():
            return cls(())
        return cls.of(parse_phrases(path.read_text(encoding="utf-8")))

    def mentions(self, text: str) -> list[Mention]:
        return [
            Mention(phrase, text.count("\n", 0, match.start()) + 1)
            for phrase, pattern in self.rules
            for match in pattern.finditer(text)
        ]


def render(findings: Iterable[Finding], message: str) -> str:
    seen = dict.fromkeys(findings)
    lines = [f'Forbidden mention of "{found.phrase}" in {found.where}' for found in seen]
    return "\n".join([*lines, "", message])


def findings_in_text(phrases: ForbiddenPhrases, label: str, text: str) -> list[Finding]:
    where_multiline = "\n" in text.strip("\n")
    return [
        Finding(mention.phrase, f"{label}, line {mention.line}" if where_multiline else label)
        for mention in phrases.mentions(text)
    ]


def added_lines(diff: str) -> list[tuple[str, int, str]]:
    added: list[tuple[str, int, str]] = []
    path = ""
    number = 0
    in_hunk = False
    for line in diff.split("\n"):
        hunk = _HUNK.match(line)
        if line.startswith("diff --git "):
            in_hunk = False
        elif not in_hunk and line.startswith("+++ "):
            path = line[len("+++ b/") :].rstrip("\t").strip('"')
        elif hunk:
            in_hunk = True
            number = int(hunk.group(1))
        elif in_hunk and line.startswith("+"):
            added.append((path, number, line[1:]))
            number += 1
    return added
