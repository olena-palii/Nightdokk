import logging
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from threading import Event, Lock
from typing import Protocol

from nightdokk.core.ports import ClockPort, MainComparison, PageVersionReader, RunningCode
from nightdokk.features.updates.models import (
    ChangeKind,
    MissingCommit,
    UpdateState,
    UpdateStatus,
    kinds_of,
)

_logger = logging.getLogger(__name__)
_CHECK_INTERVAL = timedelta(minutes=30)
_RETRY_INTERVAL = timedelta(minutes=5)
_TICK_SECONDS = 10
_LISTED_COMMITS = 100
_SHORT_COMMIT = 7

type StartScripts = Mapping[str, str | None]


@dataclass(frozen=True)
class NpmStart:
    scripts: StartScripts | None = None
    page_version: PageVersionReader | None = None


class CodeRepository(Protocol):
    def running_code(self) -> RunningCode: ...

    def has_remote(self) -> bool: ...

    def fetch_main(self, is_stopped: Callable[[], bool]) -> str: ...

    def compare_with_main(self, commit: str, latest: str, limit: int) -> MainComparison: ...

    def has_files(self, commit: str, files: StartScripts) -> bool: ...


def print_kinds_since(code: CodeRepository, before: str) -> None:
    changed = code.compare_with_main(before, code.running_code().commit, 0).changed_files
    print(*_changed_kinds(changed))


def _changed_kinds(paths: Iterable[str]) -> tuple[ChangeKind, ...]:
    return kinds_of(paths, (), starts_again=False)


def _state(comparison: MainComparison, *, changed: bool) -> UpdateState:
    if comparison.ahead > 0:
        return "diverged"
    if comparison.behind > 0:
        return "behind"
    return "local_changes" if changed else "up_to_date"


def _changed(status: UpdateStatus, **changes: object) -> UpdateStatus:
    return UpdateStatus.model_validate(status.model_dump() | changes)


class CheckStoppedError(Exception):
    def __init__(self) -> None:
        super().__init__("Nightdokk is stopping")


class UpdateService:
    def __init__(
        self,
        code: CodeRepository | None,
        clock: ClockPort,
        npm_start: NpmStart,
        stop_requested: Callable[[], bool] = lambda: False,
    ) -> None:
        self._stop_requested = stop_requested
        self._page_version = npm_start.page_version
        self._start_scripts = npm_start.scripts
        self._code = code
        self._clock = clock
        self._next_check: datetime | None = None
        self._stopped = Event()
        self._checking = Lock()
        self._fetching = Lock()
        self._startup = self._at_startup(code)
        self._status = self._startup

    @property
    def backend_commit(self) -> str | None:
        return self._startup.commit

    def status(self) -> UpdateStatus:
        known, shown = self._status, self._not_compared()
        return known if known.commit == shown.commit else shown

    def keep_checking(self) -> None:
        while not self._stopped.is_set():
            self.check_if_due()
            self._stopped.wait(_TICK_SECONDS)

    def stop(self) -> None:
        self._stopped.set()
        with self._fetching:
            pass

    def _is_stopped(self) -> bool:
        return self._stopped.is_set() or self._stop_requested()

    def check_if_due(self) -> None:
        with self._checking:
            self._check_main(only_if_due=True)

    def check_now(self) -> UpdateStatus:
        with self._checking:
            self._check_main(only_if_due=False)
            if self._is_stopped():
                raise CheckStoppedError
            return self.status()

    def _check_main(self, *, only_if_due: bool) -> None:
        shown = self._not_compared()
        if self._code is None or shown.commit is None:
            return
        if self._status.commit != shown.commit:
            self._status, self._next_check = shown, None
        due = self._next_check is None or self._clock.now() >= self._next_check
        if only_if_due and not due:
            return
        succeeded = self._check(self._code, shown.commit)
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
            brings=(),
            keeps_running=False,
            checked_at=None,
        )

    def _not_compared(self) -> UpdateStatus:
        page = None if self._page_version is None else self._page_version()
        if page is None:
            return self._startup
        return _changed(
            self._startup,
            commit=page.commit,
            short_commit=page.commit[:_SHORT_COMMIT],
            has_local_changes=False,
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
                if self._is_stopped():
                    return False
                latest = code.fetch_main(self._is_stopped)
            comparison = code.compare_with_main(commit, latest, _LISTED_COMMITS)
            brings = self._kinds(code, latest, comparison) if comparison.behind > 0 else ()
        except Exception as exc:
            self._fail(exc)
            return False
        self._status = self._compared(comparison, brings)
        return True

    def _kinds(
        self, code: CodeRepository, latest: str, comparison: MainComparison
    ) -> tuple[ChangeKind, ...]:
        loaded = self._start_scripts
        starts_again = loaded is None or not code.has_files(latest, loaded)
        return kinds_of(comparison.changed_files, loaded or (), starts_again=starts_again)

    def _keeps_running(self, comparison: MainComparison) -> bool:
        only_page = _changed_kinds(comparison.changed_files) == ("page",)
        return comparison.behind > 0 and only_page and self._page_version is not None

    def _fail(self, error: Exception) -> None:
        if not self._is_stopped() and self._status.state != "check_failed":
            _logger.warning("Nightdokk could not check for updates: %s", error)
        self._status = _changed(self._status, state="check_failed")

    def _compared(self, comparison: MainComparison, brings: tuple[ChangeKind, ...]) -> UpdateStatus:
        return _changed(
            self._status,
            state=_state(comparison, changed=self._status.has_local_changes),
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
            brings=brings,
            keeps_running=self._keeps_running(comparison),
            checked_at=self._clock.now(),
        )
