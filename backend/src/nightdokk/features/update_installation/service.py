import logging
from datetime import datetime, timedelta
from threading import Lock
from typing import Protocol

from pydantic import ValidationError

from nightdokk.core.ports import ClockPort, UpdateCommandError
from nightdokk.features.update_installation.models import (
    SWITCHING,
    CommandStatus,
    Installation,
    UpdateRecord,
    UpdateStatus,
    installation_of,
    reason_not_to_update,
)
from nightdokk.features.updates.models import RunningVersion

_logger = logging.getLogger(__name__)
_NO_COMMAND = "This copy of Nightdokk cannot update itself. Start Nightdokk with npm start."
_NOT_READ = "The state of the last update cannot be read."
_UNDER_WAY = ("preparing", "switching")
_READ_AGAIN = timedelta(seconds=30)
_READ_AGAIN_UNDER_WAY = timedelta(seconds=1)


class UpdateCommand(Protocol):
    @property
    def can_install(self) -> bool: ...

    def status(self) -> str: ...

    def start(self) -> None: ...


class SessionImage(Protocol):
    def is_outdated(self) -> bool | None: ...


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
        image: SessionImage | None = None,
    ) -> None:
        self._command = command
        self._versions = versions
        self._clock = clock
        self._image = image
        self._build_image: bool | None = None
        self._image_read_at: datetime | None = None
        self._lock = Lock()
        self._starts = 0
        self._known: CommandStatus | None = None
        self._switch: tuple[str, datetime] | None = None
        self._switch_seconds = 0.0
        self._start_again: bool | None = None
        self._read_at: datetime | None = None

    def status(self) -> UpdateStatus:
        with self._lock:
            version = self._versions.status()
            return _joined(version, self._recent(version))

    def start(self) -> UpdateStatus:
        starts_before = self._starts
        version = self._versions.status()
        with self._lock:
            installation = self._read(version)
            if installation.phase in _UNDER_WAY or self._starts != starts_before:
                return _joined(version, installation)
            if self._command is None or installation.blocked is not None:
                raise UpdateRefusedError(installation.blocked or _NO_COMMAND)
            if version.behind == 0:
                raise UpdateRefusedError("There is nothing to install.")
            return _joined(version, self._started(self._command, version))

    def _started(self, command: UpdateCommand, version: RunningVersion) -> Installation:
        try:
            command.start()
        except UpdateCommandError:
            installation = self._read(version)
            if installation.phase in _UNDER_WAY:
                return installation
            raise
        self._starts += 1
        return self._read(version)

    def _recent(self, version: RunningVersion) -> Installation:
        if self._read_at is None:
            return self._read(version)
        update = self._known and self._known.update
        changes = update is not None and update.phase in ("preparing", *SWITCHING)
        interval = _READ_AGAIN_UNDER_WAY if changes else _READ_AGAIN
        is_recent = self._clock.now() - self._read_at < interval
        return self._installation(version) if is_recent else self._read(version)

    def _read(self, version: RunningVersion) -> Installation:
        now = self._clock.now()
        self._known = None if self._command is None else _ask(self._command)
        self._read_at = now
        if self._known is not None:
            update = self._known.update
            self._switch_seconds = self._seconds_of_switch(update, now)
            self._start_again = update is not None and bool(update.start_again)
        return self._installation(version)

    def _installation(self, version: RunningVersion) -> Installation:
        found = self._found(version)
        self._look_at_image()
        return Installation.model_validate({**dict(found), "build_image": self._build_image})

    def _found(self, version: RunningVersion) -> Installation:
        status = self._known
        if status is None:
            blocked = _NO_COMMAND if self._command is None else _NOT_READ
            return Installation(blocked=blocked, start_again=self._start_again)
        found = installation_of(status, version.commit, self._switch_seconds)
        blocked = reason_not_to_update(version, status, found.phase)
        return Installation.model_validate({**dict(found), "blocked": blocked})

    def _look_at_image(self) -> None:
        now = self._clock.now()
        if self._image is None:
            return
        if self._image_read_at is None or now - self._image_read_at >= _READ_AGAIN:
            outdated = self._image.is_outdated()
            self._build_image = self._build_image if outdated is None else outdated
            self._image_read_at = now

    def _seconds_of_switch(self, update: UpdateRecord | None, now: datetime) -> float:
        if update is None or update.phase not in SWITCHING:
            self._switch = None
            return 0
        if self._switch is None or self._switch[0] != update.id:
            self._switch = (update.id, now)
        return (now - (update.ready_at or self._switch[1])).total_seconds()


def _ask(command: UpdateCommand) -> CommandStatus | None:
    try:
        status = CommandStatus.model_validate_json(command.status())
        supervised = status.supervised and command.can_install
        return CommandStatus(supervised=supervised, update=status.update)
    except (UpdateCommandError, ValidationError) as exc:
        _logger.warning("The state of the last update cannot be read: %s", exc)
        return None


def _joined(version: RunningVersion, installation: Installation) -> UpdateStatus:
    return UpdateStatus(**dict(version), installation=installation)
