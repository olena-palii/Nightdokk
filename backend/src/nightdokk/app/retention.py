import logging
import re
import shutil
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from nightdokk.app.branches import BranchFetcher
from nightdokk.app.session_host import SessionHost
from nightdokk.core.models import Session
from nightdokk.core.ports import BackupFailedError, RetentionRepositoryPort

_DAILY = re.compile(r"daily-(\d{4}-\d{2}-\d{2})\.db")
_WEEKLY = re.compile(r"weekly-\d{4}-W\d{2}\.db")
_WORKSPACE_TTL = timedelta(days=7)
_UNREAD_FOLDER = "The backup folder could not be read"
_logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DailyBackups:
    days: tuple[date, ...]
    invalid: tuple[str, ...]


def read_daily_backups(backups: Path) -> DailyBackups:
    days: list[date] = []
    invalid: list[str] = []
    for path in backups.iterdir() if backups.exists() else ():
        match = _DAILY.fullmatch(path.name)
        if match is None or path.is_symlink() or not path.is_file():
            continue
        try:
            days.append(date.fromisoformat(match.group(1)))
        except ValueError:
            invalid.append(path.name)
    return DailyBackups(tuple(days), tuple(invalid))


def _has_backups(backups: Path) -> bool:
    try:
        names = [path.name for path in backups.iterdir()]
    except FileNotFoundError:
        return False
    return any(_DAILY.fullmatch(name) or _WEEKLY.fullmatch(name) for name in names)


@dataclass(frozen=True)
class RetentionPolicy:
    backups: Path
    artifact_ttl: timedelta = timedelta(days=30)

    def __post_init__(self) -> None:
        if self.artifact_ttl <= timedelta():
            raise ValueError("Artifact TTL must be positive")


class RetentionService:
    def __init__(
        self,
        *,
        repository: RetentionRepositoryPort,
        branches: BranchFetcher,
        host: SessionHost,
        policy: RetentionPolicy,
    ) -> None:
        self._repository = repository
        self._vcs = host.vcs
        self._branches = branches
        self._clock = host.clock
        self._storage = host.storage
        self._artifacts = host.storage.artifacts
        self._backups = policy.backups
        self._artifact_ttl = policy.artifact_ttl
        self._switch = Lock()

    def run(self) -> None:
        now = self._clock.now().astimezone(UTC)
        self._repository.prune_events_before(now - timedelta(days=90))
        self._repository.compact()
        workspace_cutoff = now - _WORKSPACE_TTL
        artifact_cutoff = now - self._artifact_ttl
        for session in self._repository.expired_sessions(max(workspace_cutoff, artifact_cutoff)):
            self._prune(session, workspace_cutoff, artifact_cutoff)

        with self._switch:
            self._decide()
            if self._repository.auto_backup():
                self._back_up(now)

    def auto_backup(self) -> bool:
        return bool(self._repository.auto_backup())

    def backup_failure(self) -> str | None:
        return self._repository.backup_failure()

    def decide_auto_backup(self) -> None:
        with self._switch:
            self._decide()

    def set_auto_backup(self, enabled: bool) -> None:
        with self._switch:
            self._change(enabled)

    def _decide(self) -> None:
        if self._repository.auto_backup() is not None:
            return
        shown = self._repository.backup_failure()
        copy_failed = shown is not None and not shown.startswith(_UNREAD_FOLDER)
        try:
            switched_off = _has_backups(self._backups)
        except OSError as exc:
            _logger.exception("It is not known yet whether daily backups were switched off")
            if not copy_failed:
                self._repository.set_backup_failure(f"{_UNREAD_FOLDER}: {exc}")
            return
        if not copy_failed:
            self._repository.set_backup_failure(None)
        self._repository.set_auto_backup(not switched_off)

    def _change(self, enabled: bool) -> None:
        if not enabled:
            self._repository.set_backup_failure(None)
        else:
            turning_on = not self._repository.auto_backup()
            self._back_up(self._clock.now().astimezone(UTC), refresh_daily=turning_on)
        self._repository.set_auto_backup(enabled)

    def _back_up(self, now: datetime, *, refresh_daily: bool = False) -> None:
        week = now.isocalendar()
        daily = f"daily-{now.date().isoformat()}.db"
        weekly = f"weekly-{week.year:04d}-W{week.week:02d}.db"
        try:
            self._rotate(daily, _DAILY, 7, refresh=refresh_daily)
            self._rotate(weekly, _WEEKLY, 4)
        except OSError as exc:
            failure = f"The backup folder could not be written: {exc}"
            self._repository.set_backup_failure(failure)
            raise BackupFailedError(failure) from exc
        except BackupFailedError as exc:
            self._repository.set_backup_failure(str(exc))
            raise
        self._repository.set_backup_failure(None)

    def _prune(
        self, session: Session, workspace_cutoff: datetime, artifact_cutoff: datetime
    ) -> None:
        archived_at = session.archived_at
        if archived_at is None:
            raise ValueError(f"Expired session {session.id} is not archived")
        workspace = self._storage.workspace(session)
        if (
            workspace.exists()
            and self._repository.is_last_in_expired_workspace(session.id, workspace_cutoff)
            and self._commits_are_safe(session)
        ):
            self._vcs.remove_workspace(workspace)
        if archived_at < artifact_cutoff and not session.pinned:
            artifacts = self._artifacts / str(session.id)
            if artifacts.is_dir() and not artifacts.is_symlink():
                shutil.rmtree(artifacts)

    def _commits_are_safe(self, session: Session) -> bool:
        fetch = session.branch_fetch
        if fetch is None or fetch.kind in ("failed", "no_workspace", "forbidden_mention"):
            fetch = self._branches.fetch(session)
        return fetch is not None and fetch.kind in ("fetched", "up_to_date")

    def _rotate(
        self, name: str, pattern: re.Pattern[str], keep: int, *, refresh: bool = False
    ) -> None:
        self._backups.mkdir(parents=True, exist_ok=True)
        destination = self._backups / name
        if refresh or not destination.exists():
            with TemporaryDirectory(dir=self._backups) as directory:
                pending = Path(directory) / name
                self._repository.backup_to(pending)
                pending.replace(destination)
        backups = sorted(
            (
                path
                for path in self._backups.iterdir()
                if pattern.fullmatch(path.name) and not path.is_symlink() and path.is_file()
            ),
            reverse=True,
        )
        for expired in backups[keep:]:
            expired.unlink(missing_ok=True)
