from collections.abc import Callable
from typing import Protocol

from pydantic import ValidationError

from nightdokk.core.ports import UpdateCommandError
from nightdokk.features.installation.models import (
    UNKNOWN_COMMIT,
    CommandStatus,
    Installation,
    installation_of,
    reason_not_to_update,
)
from nightdokk.features.updates.models import UpdateStatus

_OTHER_CODE = (
    "The folder of Nightdokk has other code than the version that runs, so a failed update "
    "could not go back. Stop Nightdokk on the computer, run npm start and update again."
)
_NOT_BY_NPM_START = (
    "Nightdokk cannot update itself the way it was started. "
    "Stop it on the computer and run npm start."
)


VersionReader = Callable[[], UpdateStatus]


class UpdateRefusedError(RuntimeError):
    pass


class UpdateCommand(Protocol):
    def status(self) -> str: ...

    def start(self, running: str) -> str | None: ...


class InstallationService:
    def __init__(
        self,
        command: UpdateCommand | None,
        commit_of_folder: Callable[[], str] | None,
        version: VersionReader,
    ) -> None:
        self._command = command
        self._commit_of_folder = commit_of_folder
        self._version = version

    def _checked_command(self) -> tuple[UpdateCommand, str]:
        if self._command is None:
            raise UpdateRefusedError(_NOT_BY_NPM_START)
        running = self._version().commit
        if running is None or self._commit_of_folder is None:
            raise UpdateRefusedError(UNKNOWN_COMMIT)
        if self._commit_of_folder() != running:
            raise UpdateRefusedError(_OTHER_CODE)
        return self._command, running

    def status(self) -> Installation:
        version = self._version()
        try:
            command, running = self._checked_command()
        except UpdateRefusedError as refused:
            return Installation(blocked=str(refused), running_commit=version.commit)
        stored = _read(command)
        shown = installation_of(stored, running)
        blocked = None if shown.is_under_way else reason_not_to_update(version)
        run = None if stored.update is None else stored.update.id
        more = {"blocked": blocked, "running_commit": running, "run": run}
        return Installation.model_validate({**dict(shown), **more})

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
