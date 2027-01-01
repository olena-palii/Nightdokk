from datetime import UTC, date, timedelta
from pathlib import Path

from nightdokk.app.retention import DailyBackups, read_daily_backups
from nightdokk.core.ports import ClockPort
from nightdokk.features.doctor_database.models import (
    BusyDatabase,
    Check,
    CurrentDatabase,
    DatabaseState,
    MissingDatabase,
    NewerDatabase,
    OutdatedDatabase,
    Passed,
    Problem,
    UnusableDatabase,
)
from nightdokk.features.doctor_database.ports import DatabaseProbe

_MAX_BACKUP_AGE = timedelta(days=1)


def database_checks(
    probe: DatabaseProbe, clock: ClockPort, database: Path, backups: Path
) -> tuple[Check, Check]:
    state = probe.inspect()
    today = clock.now().astimezone(UTC).date()
    return _database_check(database, state), _backups_check(backups, state, today)


def _database_check(path: Path, state: DatabaseState) -> Check:
    match state:
        case CurrentDatabase():
            return Passed(name="database", message=f"{path} is writable and migrated")
        case MissingDatabase():
            status, message = "warn", f"{path} does not exist yet"
            fix = "run `npm start`, which creates it"
        case BusyDatabase():
            status, message = "warn", f"{path} is busy with another write"
            fix = "try again"
        case UnusableDatabase(reason):
            status, message = "fail", f"{path} cannot be read and written: {reason}"
            fix = "check the file's permissions, or restore it from a backup"
        case OutdatedDatabase(pending):
            status, message = "fail", f"migrations not applied: {', '.join(pending)}"
            fix = "restart Nightdokk, which applies them"
        case NewerDatabase(unknown):
            status, message = "fail", f"migrations unknown to this code: {', '.join(unknown)}"
            fix = "update Nightdokk, or restore the copy made before the update"
    return Problem(name="database", status=status, message=message, fix=fix)


def _backups_check(folder: Path, state: DatabaseState, today: date) -> Check:
    if not isinstance(state, CurrentDatabase):
        return Problem(
            name="backups", status="warn", message="not checked", fix="fix the database first"
        )
    if state.backup_failure is not None:
        fix = "check the log; if the database is damaged, restore an earlier copy"
        message = f"the last backup failed: {state.backup_failure}"
        return Problem(name="backups", status="fail", message=message, fix=fix)
    if not state.auto_backup:
        return Passed(name="backups", message="daily backups are turned off")
    try:
        found = read_daily_backups(folder)
    except OSError as error:
        message = f"{folder} cannot be read: {error.strerror}"
        return Problem(
            name="backups", status="fail", message=message, fix="check the folder's permissions"
        )
    return _freshness(folder, found, today, running=state.in_use)


def _freshness(folder: Path, found: DailyBackups, today: date, *, running: bool) -> Check:
    newest = max((day for day in found.days if day <= today), default=None)
    odd = [*found.invalid, *(f"daily-{day}.db" for day in found.days if day > today)]
    ignored = f"; not a past date: {', '.join(sorted(odd))}" if odd else ""
    if newest is not None and today - newest <= _MAX_BACKUP_AGE:
        message = f"newest daily backup is from {newest}{ignored}"
        if not odd:
            return Passed(name="backups", message=message)
        return Problem(
            name="backups", status="warn", message=message, fix=f"rename or delete them in {folder}"
        )
    age = "no daily backup" if newest is None else f"newest daily backup is from {newest}"
    message = f"{age} in {folder}{ignored}"
    if newest is not None and not running:
        fix = "start Nightdokk, which backs up as it starts"
        return Problem(name="backups", status="warn", message=message, fix=fix)
    fix = "restart Nightdokk, which backs up as it starts, and check its log"
    return Problem(name="backups", status="fail", message=message, fix=fix)
