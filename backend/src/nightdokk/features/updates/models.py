from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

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

_ALREADY_THERE = (
    "The folder of Nightdokk already has the newest version, but an older one is running. "
    "Stop Nightdokk on the computer and run npm start."
)
_STUCK = (
    "The switch to the new version does not go on. If this stays so for a few minutes, "
    "stop Nightdokk on the computer and run npm start. It finishes the switch or goes back."
)


class MissingCommit(BaseModel):
    model_config = ConfigDict(frozen=True)

    commit: str
    short_commit: str
    title: str


class UpdateStatus(BaseModel):
    model_config = ConfigDict(frozen=True)

    state: UpdateState
    commit: str | None
    short_commit: str | None
    has_local_changes: bool
    ahead: int
    behind: int
    missing: tuple[MissingCommit, ...]
    checked_at: datetime | None


InstallationPhase = Literal["none", "preparing", "switching", "stuck", "done", "failed"]


class Installation(BaseModel):
    model_config = ConfigDict(frozen=True, json_schema_serialization_defaults_required=True)

    phase: InstallationPhase = "none"
    step: str | None = None
    short_commit: str | None = None
    problem: str | None = None
    blocked: str | None = None
    running_commit: str | None = None

    @property
    def is_under_way(self) -> bool:
        return self.phase in {"preparing", "switching"}


class InstalledVersion(BaseModel):
    commit: str


class UpdateRecord(BaseModel):
    phase: str
    step: str | None = None
    to: InstalledVersion | None = None
    problem: str | None = None


class CommandStatus(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel)

    update: UpdateRecord | None
    command_runs: bool
    supervised: bool

    def is_stuck(self, commit: str | None, running: str | None) -> bool:
        if self.update is not None and self.update.phase == "trying":
            return not self.supervised or commit != running
        return not self.supervised or not self.command_runs


def installation_of(status: CommandStatus, version: UpdateStatus) -> Installation:
    update, running = status.update, version.commit
    if update is None:
        return Installation()
    commit = None if update.to is None else update.to.commit
    short = None if commit is None else commit[:7]
    match update.phase:
        case "preparing":
            return Installation(phase="preparing", step=update.step)
        case "ready" if update.problem is not None:
            return Installation(phase="failed", problem=update.problem)
        case "ready" | "claimed" | "trying" if status.is_stuck(commit, running):
            return Installation(phase="stuck", short_commit=short, problem=_STUCK)
        case "ready" | "claimed" | "trying":
            return Installation(phase="switching", short_commit=short)
        case "failed":
            return Installation(phase="failed", short_commit=short, problem=update.problem)
        case "done" if commit is not None and commit == running:
            return Installation(phase="done", short_commit=short)
        case "already_running" if commit in {missing.commit for missing in version.missing}:
            return Installation(phase="failed", short_commit=short, problem=_ALREADY_THERE)
        case _:
            return Installation()


def reason_not_to_update(version: UpdateStatus) -> str | None:
    if version.commit is None:
        return "Nightdokk cannot read which commit it runs from."
    if version.checked_at is None:
        if version.state == "checking":
            return "Nightdokk is comparing this version with main."
        return "This version could not be compared with main."
    if version.ahead > 0:
        return (
            "This version has commits that main does not have, and an update would leave them "
            "out. Run npm run update on the computer. It says how to leave them."
        )
    return None if version.behind > 0 else "There is nothing to install."
