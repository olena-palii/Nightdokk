from collections.abc import Iterable, Mapping
from pathlib import PurePosixPath
from typing import Annotated

from pydantic import Field

from nightdokk.core.models import DomainModel
from repo_checks.project_config import (
    LabelGroup,
    LabelRules,
    feature_folder,
    feature_name,
    label,
    matches,
)


class LabelStyle(DomainModel):
    colour: Annotated[str, Field(pattern=r"^[0-9a-f]{6}$")]
    description: Annotated[str, Field(min_length=1, max_length=100)]


GROUP_STYLES: Mapping[LabelGroup, LabelStyle] = {
    "area": LabelStyle(
        colour="1d76db", description="Part of the code: ui, backend, data, infra or docs"
    ),
    "feature": LabelStyle(colour="0e8a16", description="Feature folder the change touches"),
    "lang": LabelStyle(colour="5319e7", description="Programming language of the changed files"),
    "size": LabelStyle(
        colour="fbca04", description="Lines added plus deleted, without ignored files"
    ),
}

LANGUAGES: Mapping[str, str] = {
    ".py": "python",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".sql": "sql",
    ".sh": "shell",
    ".bash": "shell",
    ".css": "css",
}

SIZES: tuple[tuple[str, int], ...] = (("xs", 10), ("s", 100), ("m", 300), ("l", 700))
LARGEST_SIZE = "xl"


class ChangedFile(DomainModel):
    path: PurePosixPath
    previous_path: PurePosixPath | None = None
    additions: Annotated[int, Field(ge=0)]
    deletions: Annotated[int, Field(ge=0)]

    @property
    def paths(self) -> tuple[PurePosixPath, ...]:
        return (self.path,) if self.previous_path is None else (self.path, self.previous_path)


MOST_FEATURES = 5
MANY_FEATURES = "cross-cutting"


def size_of(lines: int) -> str:
    return next((size for size, below in SIZES if lines < below), LARGEST_SIZE)


def label_group(name: str) -> LabelGroup | None:
    group = name.partition("/")[0]
    return next((known for known in GROUP_STYLES if known == group), None)


def compute_labels(rules: LabelRules, files: Iterable[ChangedFile]) -> frozenset[str]:
    files = tuple(files)
    paths = [path for file in files for path in file.paths]
    labels: set[str] = set()
    features: set[str] = set()

    for area, patterns in rules.areas.items():
        if any(matches(pattern, path) for pattern in patterns for path in paths):
            labels.add(label("area", area))

    for pattern in rules.features:
        for path in paths:
            folder = feature_folder(pattern, path)
            if folder is not None and (name := feature_name(folder)) not in rules.shared:
                features.add(label("feature", name))

    for path in paths:
        language = LANGUAGES.get(path.suffix)
        if language is not None:
            labels.add(label("lang", language))

    lines = sum(
        file.additions + file.deletions
        for file in files
        if not any(matches(pattern, path) for pattern in rules.size_ignores for path in file.paths)
    )
    labels.add(label("size", size_of(lines)))
    labels |= features if len(features) <= MOST_FEATURES else {label("feature", MANY_FEATURES)}
    return frozenset(labels)
