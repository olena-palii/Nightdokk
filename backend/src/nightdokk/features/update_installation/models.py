from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from nightdokk.features.updates.models import RunningVersion

InstallationPhase = Literal["none", "preparing", "switching", "stuck", "done", "failed"]
SWITCH_SECONDS = 90
_SWITCHING = ("ready", "claimed", "trying")
_NOT_PICKED_UP = (
    "Version {version} is installed, but the running Nightdokk has not switched to it. "
    "Stop Nightdokk on the computer and run npm start."
)
_CUT_SHORT = (
    "The switch to version {version} does not go on. The disk of the computer may be full, and "
    "the terminal window of npm start shows the reason. Free some space, then stop Nightdokk "
    "and run npm start. It finishes the switch or goes back."
)


class Installation(BaseModel):
    model_config = ConfigDict(frozen=True)

    phase: InstallationPhase = "none"
    step: str | None = None
    short_commit: str | None = None
    problem: str | None = None
    finished_at: datetime | None = None
    start_again: bool = False
    build_image: bool = False
    blocked: str | None = None


class UpdateStatus(RunningVersion):
    installation: Installation


class InstalledVersion(BaseModel):
    commit: str


class UpdateRecord(BaseModel):
    id: str
    phase: str
    step: str | None = None
    to: InstalledVersion | None = None
    problem: str | None = None
    finished_at: datetime | None = Field(None, alias="finishedAt")
    start_again: tuple[str, ...] = Field((), alias="startAgain")
    image: bool = False


class CommandStatus(BaseModel):
    supervised: bool
    update: UpdateRecord | None


def installation_of(
    status: CommandStatus, running: str | None, seconds_in_phase: float
) -> Installation:
    update = status.update
    if update is None:
        return Installation()
    commit = None if update.to is None else update.to.commit
    short = None if commit is None else commit[:7]
    if update.phase == "preparing":
        return Installation(phase="preparing", step=update.step)
    if update.phase in _SWITCHING:
        if status.supervised and seconds_in_phase < SWITCH_SECONDS:
            return Installation(phase="switching", short_commit=short)
        text = _NOT_PICKED_UP if update.phase == "ready" else _CUT_SHORT
        return Installation(
            phase="stuck", short_commit=short, problem=text.format(version=short or "unknown")
        )
    if update.phase == "failed":
        return Installation(
            phase="failed",
            short_commit=short,
            problem=update.problem or "The reason is not known",
            finished_at=update.finished_at,
        )
    if update.phase == "done" and commit is not None and commit == running:
        return Installation(
            phase="done",
            short_commit=short,
            finished_at=update.finished_at,
            start_again=bool(update.start_again),
            build_image=update.image,
        )
    return Installation()


def reason_not_to_update(
    version: RunningVersion, status: CommandStatus, phase: InstallationPhase
) -> str | None:
    if version.commit is None:
        return "Nightdokk cannot read which commit it runs from."
    if not status.supervised:
        return "Nightdokk was not started with npm start, so it cannot restart itself."
    if phase == "stuck":
        return "The last update has not ended."
    if version.ahead > 0:
        return (
            "This version has commits that main does not have, and an update would leave them "
            "out. Update on the computer with npm run update."
        )
    return None
