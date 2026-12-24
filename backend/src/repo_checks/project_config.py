import re
from collections.abc import Iterable, Mapping, Sequence
from functools import cache
from pathlib import PurePosixPath
from typing import Annotated, Literal

import yaml
from pydantic import AfterValidator, Field, model_validator

from nightdokk.core.models import DomainModel

Area = Literal["ui", "backend", "data", "infra", "docs"]
LabelGroup = Literal["area", "feature", "lang", "size"]

PROJECTS_FOLDER = "projects"
REPOSITORY_ROOT = "."
FEATURE_PLACEHOLDER = "{feature}"

_LABEL_PART = r"[a-z0-9]+(?:-[a-z0-9]+)*"
_LABEL_VALUE = re.compile(_LABEL_PART)
_LABEL = re.compile(f"{_LABEL_PART}/{_LABEL_PART}")
_KEY = re.compile(r"[A-Z]{2,5}")


def is_label(name: str) -> bool:
    return _LABEL.fullmatch(name) is not None


def label(group: LabelGroup, value: str) -> str:
    name = f"{group}/{value}"
    if not is_label(name):
        raise ValueError(f"Label {name!r} is not group/value in lower case")
    return name


def _check_pattern(pattern: str, *, placeholder: bool) -> str:
    parts = pattern.split("/")
    if pattern.startswith("/") or "" in parts or "." in parts or ".." in parts or "\\" in pattern:
        raise ValueError(f"Pattern {pattern!r} must be a relative path with / between folders")
    for part in parts:
        if "**" in part and part != "**":
            raise ValueError(f"Pattern {pattern!r}: ** must be a whole path segment")
    held = parts.count(FEATURE_PLACEHOLDER)
    if placeholder and held != 1:
        raise ValueError(f"Features pattern {pattern!r} needs one {FEATURE_PLACEHOLDER} segment")
    if any(("{" in part or "}" in part) and part != FEATURE_PLACEHOLDER for part in parts) or (
        not placeholder and held
    ):
        raise ValueError(
            f"Pattern {pattern!r} may hold {{ }} only as a {FEATURE_PLACEHOLDER} segment"
        )
    return pattern


def _check_path_pattern(pattern: str) -> str:
    return _check_pattern(pattern, placeholder=False)


def _check_features_pattern(pattern: str) -> str:
    return _check_pattern(pattern, placeholder=True)


def _check_label_value(value: str) -> str:
    if _LABEL_VALUE.fullmatch(value) is None:
        raise ValueError(f"{value!r} is not a label value in lower case, like week-bars")
    return value


def _check_key(key: str) -> str:
    if _KEY.fullmatch(key) is None:
        raise ValueError(f"Key {key!r} must be 2 to 5 upper-case Latin letters, like ND")
    return key


def _check_folder(folder: str) -> str:
    parts = folder.split("/")
    in_projects = (
        len(parts) == 2 and parts[0] == PROJECTS_FOLDER and parts[1] not in ("", ".", "..")
    )
    if folder != REPOSITORY_ROOT and not in_projects:
        raise ValueError(f"Folder {folder!r} must be {PROJECTS_FOLDER}/<name>, or . for Nightdokk")
    return folder


PathPattern = Annotated[str, AfterValidator(_check_path_pattern)]
FeaturesPattern = Annotated[str, AfterValidator(_check_features_pattern)]
LabelValue = Annotated[str, AfterValidator(_check_label_value)]
Patterns = Annotated[tuple[PathPattern, ...], Field(min_length=1)]


class LabelRules(DomainModel):
    areas: Mapping[Area, Patterns] = Field(default_factory=dict[Area, Patterns])
    features: tuple[FeaturesPattern, ...] = ()
    shared: tuple[LabelValue, ...] = ()
    size_ignores: tuple[PathPattern, ...] = ()

    @model_validator(mode="after")
    def shared_needs_features(self) -> "LabelRules":
        if self.shared and not self.features:
            raise ValueError("shared lists feature folders, so it needs a features pattern")
        if len(set(self.shared)) != len(self.shared):
            raise ValueError("shared lists a folder twice")
        return self


class ProjectConfig(DomainModel):
    name: LabelValue
    key: Annotated[str, AfterValidator(_check_key)]
    remote: Annotated[str, Field(min_length=1)]
    folder: Annotated[str, AfterValidator(_check_folder)]
    labels: LabelRules = Field(default_factory=LabelRules)

    @property
    def is_nightdokk(self) -> bool:
        return self.folder == REPOSITORY_ROOT


def parse_project_config(raw: object) -> ProjectConfig:
    return ProjectConfig.model_validate(raw, strict=False)


def _segment_regex(part: str) -> str:
    if part == FEATURE_PLACEHOLDER:
        return "(?P<feature>[^/]+)"
    return "".join(
        "[^/]*" if char == "*" else "[^/]" if char == "?" else re.escape(char) for char in part
    )


@cache
def _regex(pattern: str) -> re.Pattern[str]:
    out: list[str] = []
    parts = pattern.split("/")
    for index, part in enumerate(parts):
        last = index == len(parts) - 1
        if part == "**":
            out.append(".*" if last else "(?:[^/]+/)*")
            continue
        out.append(_segment_regex(part))
        if not last:
            out.append("/")
    return re.compile("".join(out))


def matches(pattern: str, path: PurePosixPath) -> bool:
    return _regex(pattern).fullmatch(path.as_posix()) is not None


def feature_folder(pattern: str, path: PurePosixPath) -> str | None:
    found = _regex(pattern).fullmatch(path.as_posix())
    return None if found is None else found["feature"]


def feature_name(folder: str) -> str:
    return folder.replace("_", "-")


def check_configs(configs: Mapping[str, ProjectConfig]) -> list[str]:
    problems: list[str] = []
    for field in ("name", "key", "folder"):
        seen: dict[str, str] = {}
        for file, config in configs.items():
            value: str = getattr(config, field)
            if value in seen:
                problems.append(f"{file}: {field} {value!r} is also used by {seen[value]}")
            else:
                seen[value] = file
    if sum(config.is_nightdokk for config in configs.values()) != 1:
        problems.append(f"Exactly one config must have folder {REPOSITORY_ROOT!r}, for Nightdokk")
    return problems


def check_project_folders(configs: Iterable[ProjectConfig], folders: Iterable[str]) -> list[str]:
    configured = {config.folder for config in configs}
    return [
        f"{PROJECTS_FOLDER}/{name} has no config in projects-configs/"
        for name in sorted(folders)
        if f"{PROJECTS_FOLDER}/{name}" not in configured
    ]


def check_project_files(
    config: ProjectConfig,
    files: Sequence[PurePosixPath],
    feature_roots: Iterable[str] = (),
) -> list[str]:
    rules = config.labels
    problems: list[str] = []
    named = [
        *(
            (f"areas.{area}", pattern)
            for area, patterns in rules.areas.items()
            for pattern in patterns
        ),
        *(("features", pattern) for pattern in rules.features),
        *(("size_ignores", pattern) for pattern in rules.size_ignores),
    ]
    for where, pattern in named:
        if not any(matches(pattern, path) for path in files):
            problems.append(f"{config.name}: {where} pattern {pattern!r} matches no file")

    folders = {
        folder
        for pattern in rules.features
        for path in files
        if (folder := feature_folder(pattern, path)) is not None
    }
    names = {feature_name(folder) for folder in folders}
    for folder in sorted(folders):
        name = feature_name(folder)
        if name not in rules.shared and _LABEL_VALUE.fullmatch(name) is None:
            problems.append(
                f"{config.name}: feature folder {folder!r} does not make a label in lower case"
            )
    for name in rules.shared:
        if name not in names:
            problems.append(f"{config.name}: shared {name!r} is not a feature folder")

    for root in feature_roots:
        prefix = PurePosixPath(root)
        in_root = {
            path.relative_to(prefix).parts[0]
            for path in files
            if path.is_relative_to(prefix) and len(path.relative_to(prefix).parts) > 1
        }
        for folder in sorted(in_root - folders):
            problems.append(
                f"{config.name}: {root}/{folder} is neither a feature nor listed in shared"
            )
    return problems


def load_project_config_yaml(text: str) -> ProjectConfig:
    try:
        raw: object = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid project config YAML: {exc}") from exc
    return parse_project_config(raw)
