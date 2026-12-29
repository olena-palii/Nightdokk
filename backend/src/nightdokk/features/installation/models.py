from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from nightdokk.features.updates.models import MissingCommit, UpdateStatus

UNKNOWN_COMMIT = "Nightdokk cannot read which commit it runs from."
_STUCK = (
    "The switch to the new version does not go on. If this stays so for a few minutes, "
    "stop Nightdokk on the computer and run npm start. It finishes the switch or goes back. "
    "When there is a corrected version, npm run update in a terminal installs it."
)


InstallationPhase = Literal[
    "none", "preparing", "switching", "stuck", "done", "already_running", "failed"
]


class LastUpdate(BaseModel):
    model_config = ConfigDict(frozen=True)

    finished_at: datetime | None
    count: int
    commits: tuple[MissingCommit, ...]


class Installation(BaseModel):
    model_config = ConfigDict(frozen=True, json_schema_serialization_defaults_required=True)

    phase: InstallationPhase = "none"
    step: str | None = None
    short_commit: str | None = None
    problem: str | None = None
    blocked: str | None = None
    running_commit: str | None = None
    start_again: bool = False
    run: str | None = None
    image_command: str | None = None
    last_update: LastUpdate | None = None
    never_updated: bool = False

    @property
    def is_under_way(self) -> bool:
        return self.phase in {"preparing", "switching"}


class InstalledVersion(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel)

    commit: str | None
    folder: Path | None = None
    installed_at: datetime | None = None


class UpdateRecord(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel)

    id: str | None = None
    phase: str
    step: str | None = None
    to: InstalledVersion | None = None
    problem: str | None = None
    finished_at: datetime | None = None


class CommandStatus(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel)

    update: UpdateRecord | None
    command_runs: bool
    supervised: bool
    start_again: bool | None
    current: InstalledVersion | None = None
    previous: InstalledVersion | None = None

    @property
    def is_stuck(self) -> bool:
        waits = self.update is not None and self.update.phase == "ready"
        return not self.supervised or (waits and not self.command_runs)


@dataclass(frozen=True)
class InstalledChange:
    before: str | None
    after: str
    folder: Path
    finished_at: datetime | None


def installed_change(status: CommandStatus, running: str | None) -> InstalledChange | None:
    after, before, update = status.current, status.previous, status.update
    if after is None or after.folder is None or before is None:
        return None
    if after.commit is None or after.commit != running:
        return None
    is_result = update is not None and update.phase == "done"
    finished_at = update.finished_at if update and is_result else after.installed_at
    return InstalledChange(before.commit, after.commit, after.folder, finished_at)


def installation_of(status: CommandStatus, running: str | None) -> Installation:
    update = status.update
    if update is None:
        return Installation()
    commit = None if update.to is None else update.to.commit
    short = None if commit is None else commit[:7]
    match update.phase:
        case "preparing":
            return Installation(phase="preparing", step=update.step)
        case "ready" | "trying" if status.is_stuck:
            return Installation(phase="stuck", short_commit=short, problem=_STUCK)
        case "ready" | "trying":
            return Installation(phase="switching", short_commit=short)
        case "failed":
            return Installation(phase="failed", short_commit=short, problem=update.problem)
        case "done" if commit is not None and commit == running:
            start_again = status.start_again is not False
            return Installation(phase="done", short_commit=short, start_again=start_again)
        case "already_running" if commit is not None and commit == running:
            return Installation(phase="already_running", short_commit=short)
        case _:
            return Installation()


def reason_not_to_update(shown: Installation, version: UpdateStatus) -> str | None:
    if shown.is_under_way:
        return None
    if shown.phase == "stuck":
        return "An update is not finished."
    if version.commit is None:
        return UNKNOWN_COMMIT
    if version.checked_at is None:
        if version.state == "checking":
            return "Nightdokk is comparing this version with main."
        return "This version could not be compared with main."
    if version.ahead > 0:
        return (
            "This version has commits that main does not have, and an update would leave them "
            "out. Run npm run update on the computer. It says how to leave them."
        )
    return None
