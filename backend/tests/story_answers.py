import json
import re
from collections.abc import Callable, Mapping
from datetime import datetime

from demo.fakes import NOW

type Json = bool | int | float | str | list[Json] | dict[str, Json] | None

_ID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_TIME = r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)"
_COMMIT = r"(?<![0-9a-zA-Z])[0-9a-f]{40}(?![0-9a-zA-Z])"
_SHORT = r"(?<=newest-base-)[0-9a-f]{12}(?=\.bundle)"
_CHANGING = re.compile(f"(?P<id>{_ID})|(?P<time>{_TIME})|(?P<commit>{_COMMIT})|(?P<short>{_SHORT})")


class NormalForm:
    def __init__(self, folders: Mapping[str, str]) -> None:
        self._folders = sorted(folders.items(), key=lambda item: -len(item[0]))
        self._names: dict[str, dict[str, str]] = {"id": {}, "commit": {}}

    def of(self, value: Json) -> Json:
        match value:
            case str():
                return self._text(value)
            case list():
                return [self.of(each) for each in value]
            case dict():
                return {self._text(key): self._field(key, value[key]) for key in sorted(value)}
            case _:
                return value

    def _field(self, key: str, value: Json) -> Json:
        if key.endswith("_json") and isinstance(value, str):
            return self.of(json.loads(value))
        return self.of(value)

    def _text(self, text: str) -> str:
        for folder, name in self._folders:
            text = text.replace(folder, name)
        return _CHANGING.sub(self._name, text)

    def _name(self, found: re.Match[str]) -> str:
        kind, text = str(found.lastgroup), found.group()
        if kind == "time":
            return _time_since_the_begin(text)
        if kind == "short":
            commits = self._names["commit"]
            return next(name for commit, name in commits.items() if commit.startswith(text))
        known = self._names[kind]
        return known.setdefault(text, f"<{kind} {len(known) + 1}>")


def _time_since_the_begin(text: str) -> str:
    passed = round((datetime.fromisoformat(text) - NOW).total_seconds() * 1000)
    seconds = abs(passed) // 1000 if passed % 1000 == 0 else abs(passed) / 1000
    return f"<time {'-' if passed < 0 else '+'}{seconds}s>"


def events_of(stream: str) -> Json:
    return [_event(block) for block in stream.split("\n\n") if block]


def _event(block: str) -> Json:
    fields = dict(line.split(": ", 1) for line in block.split("\n"))
    return {**fields, "data": json.loads(fields["data"])}


def filled(value: Json, answers: Mapping[str, Json]) -> Json:
    match value:
        case str():
            return re.sub(r"\{([\w.]+)\}", _filler(answers), value)
        case list():
            return [filled(each, answers) for each in value]
        case dict():
            return {key: filled(each, answers) for key, each in value.items()}
        case _:
            return value


def _filler(answers: Mapping[str, Json]) -> Callable[[re.Match[str]], str]:
    def fill(found: re.Match[str]) -> str:
        name, *path = found.group(1).split(".")
        value = answers[name]
        for part in path:
            match value:
                case list():
                    value = value[int(part)]
                case dict():
                    value = value[part]
                case _:
                    raise ValueError(f"{found.group()} names nothing")
        if not isinstance(value, str | int):
            raise TypeError(f"{found.group()} is neither a text nor a number")
        return str(value)

    return fill
