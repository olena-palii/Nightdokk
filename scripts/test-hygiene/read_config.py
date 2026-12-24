import configparser
import json
import re
import tomllib
from collections.abc import Iterator
from pathlib import Path

RETRY_PACKAGES = ("pytest-rerunfailures", "flaky")
RERUN_FLAG = re.compile(r"--reruns\b")
RETRY_FLAG = re.compile(r"--(retry|retries)\b")
ONLY_FLAG = re.compile(r"--allowOnly\b(?!=false)")
DOWNLOADS = re.compile(r"\b(curl|wget)\b")
SEPARATORS = re.compile(r"&&|\|\||[;|]")
COMMAND_KEYS = ("run", "PYTEST_ADDOPTS")

Violation = tuple[str, int, str]


def normalised(requirement: object) -> str:
    name = re.match(r"\s*([A-Za-z0-9][A-Za-z0-9._-]*)", str(requirement))
    return re.sub(r"[-_.]+", "-", name[1]).lower() if name else ""


def rules_of(command: str) -> list[str]:
    lines = command.replace("\\\n", " ").splitlines()
    parts = [
        part
        for line in lines
        if not line.lstrip().startswith("#")
        for part in SEPARATORS.split(line)
    ]
    retried = any(
        RERUN_FLAG.search(part) or (RETRY_FLAG.search(part) and not DOWNLOADS.search(part))
        for part in parts
    )
    focused = any(map(ONLY_FLAG.search, parts))
    return [rule for rule, found in (("retry", retried), ("only", focused)) if found]


def violations(command: str, place: str) -> list[Violation]:
    return [(rule, 1, place) for rule in rules_of(command)]


def read_pyproject(text: str) -> list[Violation]:
    settings = tomllib.loads(text)
    project = settings.get("project", {})
    groups = settings.get("dependency-groups", {}).values()
    extras = project.get("optional-dependencies", {}).values()
    packages = [
        *project.get("dependencies", []),
        *(item for group in (*groups, *extras) for item in group),
    ]
    options = settings.get("tool", {}).get("pytest", {}).get("ini_options", {})
    addopts = options.get("addopts", "")
    command = " ".join(addopts) if isinstance(addopts, list) else str(addopts)
    if "reruns" in options or any(normalised(item) in RETRY_PACKAGES for item in packages):
        return [("retry", 1, "<project>")]
    return violations(command, "<project>")


def read_package(text: str) -> list[Violation]:
    scripts = json.loads(text).get("scripts", {})
    return [found for name, command in scripts.items() for found in violations(command, name)]


def commands(node: object, place: str) -> Iterator[tuple[str, str]]:
    if isinstance(node, list):
        for index, item in enumerate(node):
            yield from commands(item, f"{place}.{index}")
    if not isinstance(node, dict):
        return
    named = str(node.get("name", place))
    for key, value in node.items():
        if key in COMMAND_KEYS and isinstance(value, str):
            yield value, named
        else:
            yield from commands(value, f"{place}.{key}")


def read_yaml(text: str) -> list[Violation]:
    import yaml

    found = commands(yaml.safe_load(text), "")
    return [item for command, place in found for item in violations(command, place.strip("."))]


def read_ini(text: str) -> list[Violation]:
    parser = configparser.ConfigParser(interpolation=None, strict=False)
    parser.read_string(text)
    found: list[Violation] = []
    for section in parser.sections():
        for key, value in parser.items(section):
            found += [("retry", 1, section)] if key == "reruns" else violations(value, section)
    return found


READERS = {
    ".toml": read_pyproject,
    ".json": read_package,
    ".yml": read_yaml,
    ".yaml": read_yaml,
    ".ini": read_ini,
    ".cfg": read_ini,
}


def read_config(path: str) -> list[Violation]:
    return READERS[Path(path).suffix](Path(path).read_text(encoding="utf-8"))
