import logging
from datetime import timedelta
from threading import Lock
from typing import Protocol

from pydantic import ValidationError

from nightdokk.core.ports import ClockPort, UpdateCommandError
from nightdokk.features.update_installation.models import (
    CommandStatus,
    Installation,
    UpdateStatus,
    installation_of,
    reason_not_to_update,
)
from nightdokk.features.updates.models import RunningVersion

_logger = logging.getLogger(__name__)
_NO_COMMAND = "This copy of Nightdokk cannot update itself. Start Nightdokk with npm start."
_UNDER_WAY = ("preparing", "switching")
_READ_AGAIN = timedelta(seconds=30)
_READ_AGAIN_UNDER_WAY = timedelta(seconds=1)


class UpdateCommand(Protocol):
    def status(self) -> str: ...

    def start(self) -> None: ...


class VersionSource(Protocol):
    def status(self) -> RunningVersion: ...


class UpdateRefusedError(RuntimeError):
    pass


class InstallationService:
    def __init__(
        self,
        command: UpdateCommand | None,
        versions: VersionSource,
        clock: ClockPort,
    ) -> None:
        self._command = command
        self._versions = versions
        self._clock = clock
        self._lock = Lock()
        self._known: Installation | None = None
        self._phase: tuple[str, str] | None = None
        self._phase_seen_at = clock.now()
        self._read_at = clock.now()

    def status(self) -> UpdateStatus:
        with self._lock:
            return self._joined(self._installation())

    def start(self) -> UpdateStatus:
        with self._lock:
            installation = self._read()
            if installation.phase in _UNDER_WAY:
                return self._joined(installation)
            if self._command is None or installation.blocked is not None:
                raise UpdateRefusedError(installation.blocked or _NO_COMMAND)
            if self._versions.status().behind == 0:
                raise UpdateRefusedError("There is nothing to install.")
            self._command.start()
            return self._joined(self._read())

    def _joined(self, installation: Installation) -> UpdateStatus:
        version = self._versions.status()
        return UpdateStatus(**dict(version), installation=installation)

    def _installation(self) -> Installation:
        if self._known is None:
            return self._read()
        interval = _READ_AGAIN_UNDER_WAY if self._known.phase in _UNDER_WAY else _READ_AGAIN
        age = self._clock.now() - self._read_at
        return self._known if age < interval else self._read()

    def _read(self) -> Installation:
        self._known = self._ask(self._command)
        self._read_at = self._clock.now()
        return self._known

    def _ask(self, command: UpdateCommand | None) -> Installation:
        if command is None:
            return Installation(blocked=_NO_COMMAND)
        try:
            status = CommandStatus.model_validate_json(command.status())
        except (UpdateCommandError, ValidationError) as exc:
            _logger.warning("The state of the last update cannot be read: %s", exc)
            return Installation(blocked="The state of the last update cannot be read.")
        version = self._versions.status()
        found = installation_of(status, version.commit, self._seconds_in_phase(status))
        blocked = reason_not_to_update(version, status, found.phase)
        return Installation.model_validate({**dict(found), "blocked": blocked})

    def _seconds_in_phase(self, status: CommandStatus) -> float:
        now = self._clock.now()
        phase = None if status.update is None else (status.update.id, status.update.phase)
        if phase != self._phase:
            self._phase, self._phase_seen_at = phase, now
        return (now - self._phase_seen_at).total_seconds()
