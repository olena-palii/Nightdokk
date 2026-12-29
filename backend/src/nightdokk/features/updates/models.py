import re
from collections.abc import Collection, Iterable
from datetime import datetime
from typing import Literal, get_args

from pydantic import BaseModel, ConfigDict

from nightdokk.core.ports import CommitTitle

UpdateState = Literal[
    "checking",
    "up_to_date",
    "behind",
    "diverged",
    "local_changes",
    "no_remote",
    "check_failed",
    "unknown_version",
]

ChangeKind = Literal["page", "code", "migration", "packages", "image", "start_scripts"]

_ORDER: tuple[ChangeKind, ...] = get_args(ChangeKind)
_NEVER_RUNS = re.compile(
    r"^(docs|reports|\.github|\.claude|backend/(tests|models)|frontend/(e2e|src/test))/"
    r"|\.md$|\.test\.\w+$"
)
_MIGRATION = re.compile(r"^backend/src/nightdokk/(.+/)?migrations/[^/]+\.sql$")
_PACKAGES = {"backend/uv.lock", "backend/.python-version", "frontend/package-lock.json"}


def _kind_of(path: str, start_scripts: Collection[str]) -> ChangeKind | None:
    if path in start_scripts:
        return None
    if path in _PACKAGES:
        return "packages"
    if path.startswith("containers/"):
        return "image"
    if _MIGRATION.match(path):
        return "migration"
    if _NEVER_RUNS.search(path):
        return None
    if path.startswith("frontend/"):
        return "page"
    return "code"


def kinds_of(
    paths: Iterable[str], start_scripts: Collection[str], *, starts_again: bool
) -> tuple[ChangeKind, ...]:
    found = {_kind_of(path, start_scripts) for path in paths}
    if starts_again:
        found.add("start_scripts")
    return tuple(kind for kind in _ORDER if kind in found)


class MissingCommit(BaseModel):
    model_config = ConfigDict(frozen=True)

    commit: str
    short_commit: str
    title: str


def listed(commits: Iterable[CommitTitle]) -> tuple[MissingCommit, ...]:
    return tuple(
        MissingCommit(commit=one.commit, short_commit=one.commit[:7], title=one.title)
        for one in commits
    )


class UpdateStatus(BaseModel):
    model_config = ConfigDict(frozen=True)

    state: UpdateState
    commit: str | None
    short_commit: str | None
    has_local_changes: bool
    ahead: int
    behind: int
    missing: tuple[MissingCommit, ...]
    brings: tuple[ChangeKind, ...]
    keeps_running: bool
    checked_at: datetime | None
