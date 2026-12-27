from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from nightdokk.features.updates.models import RunningVersion

InstallationPhase = Literal["none", "preparing", "switching", "stuck", "done", "failed"]
SWITCH_SECONDS = 90
SWITCHING = ("ready", "claimed", "trying")
_NOT_PICKED_UP = (
    "Version {version} is installed, but the running Nightdokk has not switched to it. "
    "Stop Nightdokk on the computer and run npm start."
)
_CUT_SHORT = (
    "The switch to version {version} does not go on. The disk of the computer may be full, and "
    "the terminal window of npm start shows the reason. Free some space, then stop Nightdokk "
    "and run npm start. It finishes the switch or goes back."
)
_NOTHING_NEWER = "Nothing newer could be installed: {problem}"
_ALREADY_THERE = (
    "The folder of Nightdokk already has version {version}, but Nightdokk was started before "
    "that. Stop Nightdokk on the computer and run npm start."
)


class Installation(BaseModel):
    model_config = ConfigDict(frozen=True, json_schema_serialization_defaults_required=True)

    phase: InstallationPhase = "none"
    step: str | None = None
    short_commit: str | None = None
    problem: str | None = None
    finished_at: datetime | None = None
    start_again: bool | None = None
    build_image: bool | None = None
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
    ready_at: datetime | None = Field(None, alias="readyAt")
    start_again: tuple[str, ...] = Field((), alias="startAgain")


class CommandStatus(BaseModel):
    supervised: bool
    update: UpdateRecord | None


def _switch(update: UpdateRecord, *, goes_on: bool) -> Installation:
    short = _short(update)
    before = _NOTHING_NEWER.format(problem=update.problem) if update.problem else None
    if goes_on:
        return Installation(phase="switching", short_commit=short, problem=before)
    text = _NOT_PICKED_UP if update.phase == "ready" else _CUT_SHORT
    problem = "\n".join(filter(None, (text.format(version=short), before)))
    return Installation(phase="stuck", short_commit=short, problem=problem)


def _result(update: UpdateRecord, running: str | None) -> Installation:
    short = _short(update)
    is_running = update.to is not None and update.to.commit == running
    if update.phase == "failed":
        problem = update.problem or "The reason is not known"
        return Installation(
            phase="failed", short_commit=short, problem=problem, finished_at=update.finished_at
        )
    if update.phase == "done" and is_running:
        return Installation(phase="done", short_commit=short, finished_at=update.finished_at)
    if update.phase == "already_running" and not is_running:
        problem = _ALREADY_THERE.format(version=short)
        return Installation(phase="failed", short_commit=short, problem=problem)
    return Installation()


def _short(update: UpdateRecord) -> str | None:
    return None if update.to is None else update.to.commit[:7]


def installation_of(
    status: CommandStatus, running: str | None, seconds_of_switch: float
) -> Installation:
    update = status.update
    if update is None:
        return Installation(start_again=False)
    if update.phase == "preparing":
        shown = Installation(phase="preparing", step=update.step)
    elif update.phase in SWITCHING:
        goes_on = status.supervised and seconds_of_switch < SWITCH_SECONDS
        shown = _switch(update, goes_on=goes_on)
    else:
        shown = _result(update, running)
    return Installation.model_validate({**dict(shown), "start_again": bool(update.start_again)})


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
    if version.state == "no_remote":
        return "The repository Nightdokk runs from has no remote named origin."
    if version.checked_at is None and version.behind == 0:
        if version.state == "checking":
            return "Nightdokk is comparing this version with main."
        return "Main could not be compared with this version, so it is not known what is missing."
    return None
