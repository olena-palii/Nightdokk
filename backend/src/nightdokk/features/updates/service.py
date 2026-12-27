import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from threading import Event, Lock
from typing import Protocol

from pydantic import ValidationError

from nightdokk.core.ports import ClockPort, MainComparison, RunningCode, UpdateCommandError
from nightdokk.features.updates.models import (
    CommandStatus,
    Installation,
    MissingCommit,
    UpdateState,
    UpdateStatus,
    installation_of,
    reason_not_to_update,
)

_logger = logging.getLogger(__name__)
_CHECK_INTERVAL = timedelta(minutes=30)
_RETRY_INTERVAL = timedelta(minutes=5)
_TICK_SECONDS = 10
_LISTED_COMMITS = 100
_SHORT_COMMIT = 7

_OTHER_CODE = (
    "The folder of Nightdokk has other code than the version that runs, so a failed update "
    "could not go back. Stop Nightdokk on the computer, run npm start and update again."
)
_NOT_BY_NPM_START = (
    "Nightdokk cannot update itself the way it was started. "
    "Stop it on the computer and run npm start."
)


class CodeRepository(Protocol):
    def commit(self) -> str: ...

    def running_code(self) -> RunningCode: ...

    def has_remote(self) -> bool: ...

    def fetch_main(self, stopped: Event) -> str: ...

    def compare_with_main(self, commit: str, latest: str, limit: int) -> MainComparison: ...


def _state(comparison: MainComparison, *, changed: bool) -> UpdateState:
    if comparison.ahead > 0:
        return "diverged"
    if comparison.behind > 0:
        return "behind"
    return "local_changes" if changed else "up_to_date"


def _changed(status: UpdateStatus, **changes: object) -> UpdateStatus:
    return UpdateStatus.model_validate(status.model_dump() | changes)


class UpdateService:
    def __init__(self, code: CodeRepository | None, clock: ClockPort) -> None:
        self._code = code
        self._clock = clock
        self._next_check: datetime | None = None
        self._stopped = Event()
        self._fetching = Lock()
        self._startup = self._at_startup(code)
        self._status = self._startup

    def status(self) -> UpdateStatus:
        return self._status

    def keep_checking(self) -> None:
        while not self._stopped.is_set():
            self.check_if_due()
            self._stopped.wait(_TICK_SECONDS)

    def stop(self) -> None:
        self._stopped.set()
        with self._fetching:
            pass

    def check_if_due(self) -> None:
        commit = self._startup.commit
        if self._code is None or commit is None:
            return
        if self._next_check is not None and self._clock.now() < self._next_check:
            return
        succeeded = self._check(self._code, commit)
        interval = _CHECK_INTERVAL if succeeded else _RETRY_INTERVAL
        self._next_check = self._clock.now() + interval

    def _at_startup(self, code: CodeRepository | None) -> UpdateStatus:
        running = None if code is None else self._running_code(code)
        commit = None if running is None else running.commit
        return UpdateStatus(
            state="unknown_version" if commit is None else "checking",
            commit=commit,
            short_commit=None if commit is None else commit[:_SHORT_COMMIT],
            has_local_changes=running is not None and running.changed,
            ahead=0,
            behind=0,
            missing=(),
            checked_at=None,
        )

    def _running_code(self, code: CodeRepository) -> RunningCode | None:
        try:
            return code.running_code()
        except Exception as exc:
            _logger.warning("The running version of Nightdokk is unknown: %s", exc)
            return None

    def _check(self, code: CodeRepository, commit: str) -> bool:
        try:
            if not code.has_remote():
                self._status = _changed(self._status, state="no_remote")
                return True
            with self._fetching:
                if self._stopped.is_set():
                    return False
                latest = code.fetch_main(self._stopped)
            comparison = code.compare_with_main(commit, latest, _LISTED_COMMITS)
        except Exception as exc:
            self._fail(exc)
            return False
        self._status = self._compared(comparison)
        return True

    def _fail(self, error: Exception) -> None:
        if not self._stopped.is_set() and self._status.state != "check_failed":
            _logger.warning("Nightdokk could not check for updates: %s", error)
        self._status = _changed(self._status, state="check_failed")

    def _compared(self, comparison: MainComparison) -> UpdateStatus:
        return _changed(
            self._startup,
            state=_state(comparison, changed=self._startup.has_local_changes),
            ahead=comparison.ahead,
            behind=comparison.behind,
            missing=[
                MissingCommit(
                    commit=commit.commit,
                    short_commit=commit.commit[:_SHORT_COMMIT],
                    title=commit.title,
                )
                for commit in comparison.missing
            ],
            checked_at=self._clock.now(),
        )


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
        version: Callable[[], UpdateStatus],
    ) -> None:
        self._command = command
        self._commit_of_folder = commit_of_folder
        self._version = version

    def status(self) -> Installation:
        version = self._version()
        if self._command is None:
            return Installation(blocked=_NOT_BY_NPM_START, running_commit=version.commit)
        running = version.commit
        if running and self._commit_of_folder and self._commit_of_folder() != running:
            return Installation(blocked=_OTHER_CODE, running_commit=running)
        shown = installation_of(_read(self._command), version.commit)
        return Installation.model_validate(
            {
                **dict(shown),
                "blocked": None if shown.is_under_way else reason_not_to_update(version),
                "running_commit": version.commit,
            }
        )

    def start(self) -> Installation:
        before = self.status()
        if before.is_under_way:
            return before
        running = before.running_commit
        if self._command is None or running is None or before.blocked is not None:
            raise UpdateRefusedError(before.blocked)
        problem = self._command.start(running)
        after = self.status()
        if problem is not None and not after.is_under_way:
            raise UpdateRefusedError(problem)
        return after


def _read(command: UpdateCommand) -> CommandStatus:
    try:
        return CommandStatus.model_validate_json(command.status())
    except ValidationError as exc:
        raise UpdateCommandError("npm run update -- --status printed something else") from exc
