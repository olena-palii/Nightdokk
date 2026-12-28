from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from pydantic import ValidationError

from nightdokk.core.ports import MainComparison, UpdateCommandError, VcsError
from nightdokk.features.installation.models import (
    UNKNOWN_COMMIT,
    CommandStatus,
    Installation,
    InstalledChange,
    LastUpdate,
    installation_of,
    installed_change,
    reason_not_to_update,
)
from nightdokk.features.updates.models import UpdateStatus, listed

_OTHER_CODE = (
    "The folder of Nightdokk has other code than the version that runs, so a failed update "
    "could not go back. Stop Nightdokk on the computer, run npm start and update again."
)
_NOT_BY_NPM_START = (
    "Nightdokk cannot update itself the way it was started. "
    "Stop it on the computer and run npm start."
)
_LISTED_COMMITS = 100
_BUILD_IMAGE = "npm run image:build"
_BUILD_OWN_IMAGE = "npm run image:build -- --here"


class UpdateRefusedError(RuntimeError):
    pass


class UpdateCommand(Protocol):
    def status(self) -> str: ...

    def start(self, running: str) -> str | None: ...


class InstalledCode(Protocol):
    def compare_with_main(self, commit: str, latest: str, limit: int) -> MainComparison: ...


@dataclass(frozen=True)
class RunningVersion:
    commit: str | None
    commit_of_folder: Callable[[], str] | None
    status: Callable[[], UpdateStatus]
    image_is_old: Callable[[], bool]
    is_the_checkout: bool


class InstallationService:
    def __init__(
        self,
        command: UpdateCommand | None,
        running: RunningVersion,
        code_in: Callable[[Path], InstalledCode],
    ) -> None:
        self._code_in = code_in
        self._compared: tuple[InstalledChange, LastUpdate] | None = None
        self._command = command
        self._commit = running.commit
        self._commit_of_folder = running.commit_of_folder
        self._version = running.status
        self._image_is_old = running.image_is_old
        self._build_image = _BUILD_OWN_IMAGE if running.is_the_checkout else _BUILD_IMAGE

    def _checked_command(self) -> tuple[UpdateCommand, str]:
        if self._command is None:
            raise UpdateRefusedError(_NOT_BY_NPM_START)
        running = self._commit
        if running is None or self._commit_of_folder is None:
            raise UpdateRefusedError(UNKNOWN_COMMIT)
        if self._commit_of_folder() != running:
            raise UpdateRefusedError(_OTHER_CODE)
        return self._command, running

    def status(self) -> Installation:
        try:
            command, _ = self._checked_command()
        except UpdateRefusedError as refused:
            return Installation(blocked=str(refused), running_commit=self._version().commit)
        stored = _read(command)
        version = self._version()
        shown = installation_of(stored, version.commit)
        blocked = reason_not_to_update(shown, version)
        run = None if stored.update is None else stored.update.id
        more = {
            "blocked": blocked,
            "running_commit": version.commit,
            "run": run,
            "last_update": self._last_update(installed_change(stored, version.commit)),
            "never_updated": stored.current is None and stored.previous is None,
            "image_command": self._build_image if self._image_is_old() else None,
        }
        return Installation.model_validate({**dict(shown), **more})

    def _last_update(self, change: InstalledChange | None) -> LastUpdate | None:
        if change is None:
            return None
        compared = self._compared
        if compared is not None and compared[0] == change:
            return compared[1]
        without_commits = LastUpdate(finished_at=change.finished_at, count=0, commits=())
        if change.before is None:
            return without_commits
        try:
            code = self._code_in(change.folder)
            found = code.compare_with_main(change.before, change.after, _LISTED_COMMITS)
        except VcsError:
            return without_commits
        last = LastUpdate(
            finished_at=change.finished_at, count=found.behind, commits=listed(found.missing)
        )
        self._compared = change, last
        return last

    def start(self) -> Installation:
        before = self.status()
        if before.is_under_way:
            return before
        if before.blocked is not None:
            raise UpdateRefusedError(before.blocked)
        command, running = self._checked_command()
        problem = command.start(running)
        after = self.status()
        if problem is not None and not after.is_under_way:
            raise UpdateRefusedError(problem)
        return after


def _read(command: UpdateCommand) -> CommandStatus:
    try:
        return CommandStatus.model_validate_json(command.status())
    except ValidationError as exc:
        raise UpdateCommandError("npm run update -- --status printed something else") from exc
