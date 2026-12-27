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
_CHANGING = ("preparing", *SWITCHING)
type _Attempt = tuple[str | None, bool]
_READ_AGAIN = timedelta(seconds=30)
_READ_AGAIN_UNDER_WAY = timedelta(seconds=1)


class UpdateCommand(Protocol):
    @property
    def can_install(self) -> bool: ...

    def status(self) -> str: ...

    def start(self, after: str | None) -> None: ...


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
        self._seen: _Attempt | None = None
        self._known: CommandStatus | None = None
        self._switch: tuple[str, datetime] | None = None
        self._switch_seconds = 0.0
        self._start_again: bool | None = None
        self._read_at: datetime | None = None

    def status(self) -> UpdateStatus:
        with self._lock:
            if self._is_old():
                self._read()
            return self._shown()

    def start(self) -> UpdateStatus:
        starts_before, seen = self._starts, self._seen
        with self._lock:
            seen = seen or self._seen
            self._read()
            shown = self._shown()
            is_news = seen is not None and seen != self._seen
            if _is_under_way(shown) or is_news or self._starts != starts_before:
                return shown
            blocked = shown.installation.blocked
            if self._command is None or blocked is not None:
                raise UpdateRefusedError(blocked or _NO_COMMAND)
            if shown.behind == 0:
                raise UpdateRefusedError("There is nothing to install.")
            return self._started(self._command, self._seen)

    def _started(self, command: UpdateCommand, seen: _Attempt | None) -> UpdateStatus:
        try:
            command.start(after=None if seen is None else seen[0])
        except UpdateCommandError:
            self._read()
            shown = self._shown()
            if _is_under_way(shown) or self._seen != seen:
                return shown
            raise
        self._read()
        self._starts += 1
        return self._shown()

    def _is_old(self) -> bool:
        if self._read_at is None:
            return True
        update = self._known and self._known.update
        changes = update is not None and update.phase in _CHANGING
        interval = _READ_AGAIN_UNDER_WAY if changes else _READ_AGAIN
        return self._clock.now() - self._read_at >= interval

    def _read(self) -> None:
        now = self._clock.now()
        self._known = None if self._command is None else _ask(self._command)
        self._read_at = now
        if self._known is not None:
            update = self._known.update
            self._seen = _attempt(update)
            self._switch_seconds = self._seconds_of_switch(update, now)
            self._start_again = update is not None and bool(update.start_again)
        self._look_at_image()

    def _shown(self) -> UpdateStatus:
        version = self._versions.status()
        found = {**dict(self._found(version)), "build_image": self._build_image}
        return UpdateStatus(**dict(version), installation=Installation.model_validate(found))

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


def _attempt(update: UpdateRecord | None) -> _Attempt:
    if update is None:
        return None, False
    return update.id, update.phase in _CHANGING


def _is_under_way(shown: UpdateStatus) -> bool:
    return shown.installation.phase in _UNDER_WAY
