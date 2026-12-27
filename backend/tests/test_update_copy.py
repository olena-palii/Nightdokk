import copy
import fcntl
import os
import shutil
import sqlite3
from collections.abc import Callable, Generator
from contextlib import closing, contextmanager, redirect_stderr
from datetime import UTC, datetime, timedelta
from functools import partial
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import pytest

from nightdokk.adapters.sqlite.database import Database, lock_file, migration_directories
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.bootstrap import main
from nightdokk.features.connected_devices.models import Device, NetworkAddress
from nightdokk.features.connected_devices.sqlite import (
    SqliteRemoteAccessStore,
    keep_only_current_access,
)
from nightdokk.features.update_copy import feature
from nightdokk.features.update_copy import sqlite as copy_files
from nightdokk.features.update_copy.sqlite import UpdateCopy
from support import create_session

NOW = datetime(2026, 12, 27, 12, tzinfo=UTC)


class Dock:
    def __init__(self, folder: Path) -> None:
        self.place(folder)
        database = Database(self.path)
        database.migrate()
        self.session = create_session(database, folder)
        store = SqliteRemoteAccessStore(database)
        store.turn_on(NetworkAddress("192.168.1.2", 5180))
        for token, name in ((b"a" * 32, "tablet"), (b"b" * 32, "phone")):
            store.add(token, Device(uuid4(), name, NOW, NOW, NOW + timedelta(days=30), NOW))
        database.close()

    def place(self, folder: Path) -> None:
        self.folder = folder
        self.path = folder / "data" / "dock.db"
        self.versions = self.path.with_name("dock.db.versions")
        self.copy = self.versions / "before-update.db"
        self.replaced = self.versions / "replaced.db"

    def run(self, action: str) -> int:
        return feature.run([action], self.path, lambda _: None)

    def update(self, sql: str = "CREATE TABLE newer (id TEXT);") -> None:
        folder = self.folder / "update"
        folder.mkdir()
        (folder / "299901010000_newer.sql").write_text(sql)
        database = Database(self.path)
        database.migrate((*migration_directories(), folder))
        database.close()

    def change(self, sql: str) -> None:
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute("PRAGMA wal_autocheckpoint = 0")
            conn.execute(sql)

    def devices(self) -> list[str]:
        database = Database(self.path)
        names = [d.name for d in SqliteRemoteAccessStore(database).devices().values()]
        database.close()
        return names

    def access_is_on(self) -> bool:
        database = Database(self.path)
        address = SqliteRemoteAccessStore(database).address()
        database.close()
        return address is not None

    def is_old(self) -> bool:
        with closing(sqlite3.connect(self.path)) as conn:
            newer = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'newer'").fetchone()
        return newer is None


def _place_of(table: str, conn: sqlite3.Connection) -> int:
    size = conn.execute("PRAGMA page_size").fetchone()[0]
    query = "SELECT rootpage FROM sqlite_master WHERE name = ?"
    return int((conn.execute(query, (table,)).fetchone()[0] - 1) * size)


def _damage_at(path: Path, place: int) -> None:
    with path.open("r+b") as file:
        file.seek(place)
        file.write(b"broken" * 100)


def _damage_table(path: Path, table: str) -> None:
    with closing(sqlite3.connect(path)) as conn:
        place = _place_of(table, conn)
    _damage_at(path, place)


@pytest.fixture
def dock(tmp_path: Path) -> Dock:
    dock = Dock(tmp_path)
    assert dock.run("make") == 0
    return dock


def test_a_migrated_database_goes_back_to_the_copy_and_is_kept_aside(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.update("CREATE TABLE newer (id TEXT); DELETE FROM sessions;")

    assert dock.run("restore") == 0

    assert capsys.readouterr().out == "restored\n"
    assert dock.is_old()
    database = Database(dock.path)
    sessions = SqliteSessionRepository(database)
    assert sessions.get_session(dock.session.id) == dock.session
    database.close()
    assert dock.devices() == ["tablet", "phone"]
    with closing(sqlite3.connect(dock.replaced)) as conn:
        assert conn.execute("SELECT count(*) FROM newer").fetchone() == (0,)


def test_a_database_without_a_new_migration_keeps_what_was_saved_after_the_copy(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.change("UPDATE projects SET name = 'Changed later'")

    assert dock.run("restore") == 0

    assert capsys.readouterr().out == "kept\n"
    with closing(sqlite3.connect(dock.path)) as conn:
        assert conn.execute("SELECT name FROM projects").fetchall() == [("Changed later",)]


@pytest.mark.parametrize(
    ("change", "devices", "access"),
    [
        ("DELETE FROM connected_devices WHERE name = 'tablet'", ["phone"], True),
        ("DELETE FROM connected_devices", [], True),
        ("DELETE FROM remote_access", [], False),
        ("ALTER TABLE connected_devices RENAME TO moved", [], False),
    ],
)
def test_the_copy_gives_no_access_that_was_taken_away(
    dock: Dock, change: str, devices: list[str], access: bool
) -> None:
    dock.update()
    dock.change(change)

    assert dock.run("restore") == 0

    assert dock.is_old()
    assert dock.devices() == devices
    assert dock.access_is_on() is access


def test_a_database_that_cannot_be_read_gives_way_to_the_copy_without_access(dock: Dock) -> None:
    dock.path.write_bytes(b"broken" * 1000)

    assert dock.run("restore") == 0

    assert dock.is_old()
    assert dock.devices() == []


def _leave_a_log(dock: Dock, *changes: str) -> dict[Path, bytes]:
    log = dock.path.with_name("dock.db-wal")
    with closing(sqlite3.connect(dock.path)) as reader:
        reader.execute("SELECT count(*) FROM projects").fetchone()
        dock.update()
        for change in changes:
            dock.change(change)
        left = {path: path.read_bytes() for path in (dock.path, log)}
    assert left[log]
    for path, content in left.items():
        path.write_bytes(content)
    return left


class Cut(BaseException):
    pass


@contextmanager
def _checkpoint_fails(monkeypatch: pytest.MonkeyPatch, code: int) -> Generator[None]:
    class Failing(sqlite3.Connection):
        def execute(self, sql: str, *parameters: Any) -> sqlite3.Cursor:
            if "wal_checkpoint" in sql:
                error = sqlite3.OperationalError("the checkpoint failed")
                error.sqlite_errorcode = code
                raise error
            return super().execute(sql, *parameters)

    with monkeypatch.context() as patched:
        patched.setattr(sqlite3, "connect", partial(sqlite3.connect, factory=Failing))
        yield


def _cut_off_before_the_copy_is_in_place(dock: Dock, monkeypatch: pytest.MonkeyPatch) -> None:
    replace = Path.replace

    def cut_off(source: Path, target: Path) -> None:
        if target == dock.path:
            raise Cut
        replace(source, target)

    with monkeypatch.context() as patched, pytest.raises(Cut):
        patched.setattr(Path, "replace", cut_off)
        dock.run("restore")


@contextmanager
def _cut_off(monkeypatch: pytest.MonkeyPatch, at: int, *, done: bool) -> Generator[None]:
    steps = 0

    def no_sync(_: Path) -> None:
        return None

    def cutting(step: Callable[..., object]) -> Callable[..., object]:
        def run(*args: object, **options: object) -> object:
            nonlocal steps
            steps += 1
            if steps == at and not done:
                raise Cut
            result = step(*args, **options)
            if steps == at:
                raise Cut
            return result

        return run

    with monkeypatch.context() as patched:
        for place, name in (
            (os, "link"),
            (Path, "replace"),
            (Path, "unlink"),
            (copy_files, "keep_only_current_access"),
        ):
            patched.setattr(place, name, cutting(getattr(place, name)))
        patched.setattr(copy_files, "_sync", cutting(no_sync))
        yield


_FULL_DISK = ("log does not fit", "half written")
_STATES = ("migrated", "damaged", "unreadable", *_FULL_DISK)


def _leave_the_log(monkeypatch: pytest.MonkeyPatch) -> None:
    def almost_full(_: Path) -> SimpleNamespace:
        return SimpleNamespace(free=3_000_000)

    monkeypatch.setattr(copy_files, "disk_usage", almost_full)


def _kept(dock: Dock, state: str) -> object:
    if state == "unreadable":
        return dock.replaced.read_bytes()
    with closing(sqlite3.connect(dock.replaced)) as conn:
        names = conn.execute("SELECT name FROM connected_devices").fetchall()
        return names, conn.execute("SELECT id FROM newer").fetchall()


def _write_half_of_the_log(dock: Dock) -> None:
    page = 4096
    log = dock.path.with_name("dock.db-wal").read_bytes()[32:]
    frames = [log[at : at + 24 + page] for at in range(0, len(log), 24 + page)]
    with dock.path.open("r+b") as file:
        for frame in frames[: len(frames) // 2]:
            file.seek((int.from_bytes(frame[:4]) - 1) * page)
            file.write(frame[24:])
    alone = dock.folder / "alone.db"
    alone.write_bytes(dock.path.read_bytes())
    with (
        closing(sqlite3.connect(alone)) as conn,
        pytest.raises(sqlite3.DatabaseError, match="malformed"),
    ):
        conn.execute("PRAGMA integrity_check(connected_devices)").fetchone()


def _fail(dock: Dock, state: str) -> list[str]:
    _leave_a_log(
        dock,
        "INSERT INTO newer VALUES ('late')",
        "DELETE FROM connected_devices WHERE name = 'tablet'",
    )
    if state == "half written":
        _write_half_of_the_log(dock)
    if state == "damaged":
        with closing(sqlite3.connect(dock.copy)) as conn:
            place = _place_of("sessions", conn)
        _damage_at(dock.path, place)
    if state == "unreadable":
        dock.path.write_bytes(b"broken" * 1000)
    return [] if state == "unreadable" else ["phone"]


def _check_what_a_cut_left(dock: Dock, state: str) -> None:
    assert dock.copy.exists()
    assert dock.path.exists()
    if state in ("migrated", "damaged"):
        assert dock.devices() == ["phone"]


def _is_refused(dock: Dock) -> bool:
    if not dock.replaced.exists() or not dock.replaced.samefile(dock.path):
        feature.refuse_unfinished_restore(dock.path)
        return False
    with pytest.raises(RuntimeError, match="Run npm start to finish it"):
        feature.refuse_unfinished_restore(dock.path)
    return True


@pytest.mark.parametrize("done", [True, False])
@pytest.mark.parametrize("state", _STATES)
def test_a_restore_cut_off_at_any_step_can_be_repeated(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    state: str,
    done: bool,
) -> None:
    first = Dock(tmp_path / "first")
    assert first.run("make") == 0
    devices = _fail(first, state)
    if state in _FULL_DISK:
        _leave_the_log(monkeypatch)
    expected = b"broken" * 1000 if state == "unreadable" else ([("phone",)], [("late",)])
    cuts = refused = 0
    while True:
        folder = tmp_path / str(cuts)
        shutil.copytree(first.path.parent, folder / "data")
        dock = copy.copy(first)
        dock.place(folder)
        finished = False
        for _ in range(2):
            with _cut_off(monkeypatch, cuts + 1, done=done):
                try:
                    finished = dock.run("restore") == 0
                except Cut:
                    refused += _is_refused(dock)
                    _check_what_a_cut_left(dock, state)
        assert UpdateCopy(dock.path).restore() is True
        assert not _is_refused(dock)
        assert _kept(dock, state) == expected
        assert dock.is_old()
        assert dock.devices() == devices
        if finished:
            break
        cuts += 1
    assert cuts >= 10
    assert refused >= 5


@pytest.mark.parametrize("table", ["sessions", "schema_migrations"])
def test_damage_outside_the_list_of_devices_leaves_access_as_it_is(dock: Dock, table: str) -> None:
    dock.update()
    dock.change("DELETE FROM connected_devices WHERE name = 'tablet'")
    _damage_table(dock.path, table)

    assert dock.run("restore") == 0

    assert dock.is_old()
    assert dock.devices() == ["phone"]
    assert dock.access_is_on()


@pytest.mark.parametrize("table", ["connected_devices", "remote_access"])
def test_a_damaged_list_of_devices_gives_no_access(dock: Dock, table: str) -> None:
    dock.update()
    _damage_table(dock.path, table)

    assert dock.run("restore") == 0

    assert dock.is_old()
    assert dock.devices() == []
    assert not dock.access_is_on()


def test_a_database_damaged_without_a_new_migration_gives_way_to_the_copy(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.change("DELETE FROM connected_devices WHERE name = 'tablet'")
    _damage_table(dock.path, "sessions")
    damaged = dock.path.read_bytes()

    assert dock.run("restore") == 0

    assert capsys.readouterr().out == "restored\n"
    assert dock.replaced.read_bytes() == damaged
    assert dock.devices() == ["phone"]
    database = Database(dock.path)
    assert SqliteSessionRepository(database).get_session(dock.session.id) == dock.session
    database.close()


@pytest.mark.parametrize("code", [sqlite3.SQLITE_FULL, sqlite3.SQLITE_CORRUPT])
def test_a_log_that_cannot_be_written_into_its_database_is_kept_beside_it(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, code: int
) -> None:
    left = _leave_a_log(dock, "INSERT INTO newer VALUES ('late')")

    with _checkpoint_fails(monkeypatch, code):
        assert dock.run("restore") == 0

    assert dock.is_old()
    kept = (dock.replaced, dock.replaced.with_name("replaced.db-wal"))
    assert [path.read_bytes() for path in kept] == list(left.values())
    with closing(sqlite3.connect(dock.replaced)) as conn:
        assert conn.execute("SELECT id FROM newer").fetchall() == [("late",)]


def test_a_disk_error_while_the_log_is_written_stops_before_anything_is_moved(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    left = _leave_a_log(dock, "DELETE FROM connected_devices WHERE name = 'tablet'")

    with _checkpoint_fails(monkeypatch, sqlite3.SQLITE_IOERR_WRITE):
        assert dock.run("restore") == 1

    assert not dock.replaced.exists()
    assert {path: path.read_bytes() for path in left} == left
    assert dock.run("restore") == 0
    assert dock.is_old()
    assert dock.devices() == ["phone"]


def test_a_log_that_was_put_aside_is_not_replaced_by_a_later_one(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    log = _leave_a_log(dock, "INSERT INTO newer VALUES ('late')")[
        dock.path.with_name("dock.db-wal")
    ]
    _leave_the_log(monkeypatch)
    _cut_off_before_the_copy_is_in_place(dock, monkeypatch)
    dock.path.with_name("dock.db-wal").write_bytes(b"later")

    assert dock.run("restore") == 0

    assert dock.is_old()
    assert dock.replaced.with_name("replaced.db-wal").read_bytes() == log


def test_a_database_that_is_put_aside_is_whole_without_its_log(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    _leave_a_log(dock, "DELETE FROM connected_devices WHERE name = 'tablet'")
    _cut_off_before_the_copy_is_in_place(dock, monkeypatch)

    assert dock.replaced.samefile(dock.path)
    assert dock.devices() == ["phone"]
    assert not dock.is_old()

    dock.change("DELETE FROM connected_devices WHERE name = 'phone'")
    assert dock.run("restore") == 0
    assert dock.is_old()
    assert dock.devices() == []


def test_a_finished_restore_that_is_repeated_says_so_and_keeps_new_work(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.update()
    assert dock.run("restore") == 0
    dock.change("UPDATE projects SET name = 'Changed later'")
    capsys.readouterr()

    assert dock.run("restore") == 0

    assert capsys.readouterr().out == "restored\n"
    with closing(sqlite3.connect(dock.path)) as conn:
        assert conn.execute("SELECT name FROM projects").fetchall() == [("Changed later",)]
    with closing(sqlite3.connect(dock.replaced)) as conn:
        assert conn.execute("SELECT count(*) FROM newer").fetchone() == (0,)


def test_the_copy_and_the_kept_log_are_on_the_disk_before_the_database_is_replaced(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    _leave_a_log(dock)
    _leave_the_log(monkeypatch)
    steps: list[Path] = []
    replace = Path.replace

    def note(source: Path, target: Path) -> None:
        steps.append(target)
        replace(source, target)

    monkeypatch.setattr(copy_files, "_sync", steps.append)
    monkeypatch.setattr(Path, "replace", note)

    assert dock.run("restore") == 0

    folders = [dock.versions, dock.path.parent]
    log = dock.replaced.with_name("replaced.db-wal")
    assert steps == [dock.copy, dock.versions, log, *folders, dock.path, *folders]


@pytest.mark.parametrize("change", ["migrated", "damaged"])
def test_a_finished_restore_is_not_reported_for_a_database_that_was_changed_since(
    dock: Dock, capsys: pytest.CaptureFixture[str], change: str
) -> None:
    dock.path.write_bytes(b"broken" * 1000)
    assert dock.run("restore") == 0
    if change == "migrated":
        dock.update()
    else:
        _damage_table(dock.path, "sessions")
    left = dock.path.read_bytes()

    assert dock.run("restore") == 1

    assert "has no copy to put back" in capsys.readouterr().err
    assert dock.path.read_bytes() == left


def test_a_new_copy_after_a_restore_does_not_change_the_database(dock: Dock) -> None:
    dock.update()
    assert dock.run("restore") == 0
    dock.change("UPDATE projects SET name = 'Changed later'")

    assert dock.run("make") == 0

    assert not dock.copy.samefile(dock.path)
    for path in (dock.copy, dock.path):
        with closing(sqlite3.connect(path)) as conn:
            assert conn.execute("SELECT name FROM projects").fetchall() == [("Changed later",)]


def test_the_copy_is_one_file_that_only_its_owner_reads(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    dock.path.chmod(0o644)
    seen: list[int] = []
    backup_to = Database.backup_to

    def look_and_back_up(database: Database, target: Path) -> None:
        seen.append(target.stat().st_mode & 0o777)
        backup_to(database, target)

    monkeypatch.setattr(Database, "backup_to", look_and_back_up)
    assert dock.run("make") == 0

    assert seen == [0o600]
    assert dock.copy.stat().st_mode & 0o777 == 0o600
    with closing(sqlite3.connect(dock.copy)) as conn:
        assert conn.execute("PRAGMA journal_mode").fetchone() == ("delete",)


def test_a_copy_that_could_not_be_put_back_from_another_disk_is_not_made(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    stat = Path.stat

    def with_another_disk(path: Path, **options: bool) -> os.stat_result:
        found = stat(path, **options)
        if path != dock.versions:
            return found
        return os.stat_result((*found[:2], found.st_dev + 1, *found[3:]))

    monkeypatch.setattr(Path, "stat", with_another_disk)

    assert dock.run("make") == 1

    assert "must be on the same disk" in capsys.readouterr().err


def test_a_disk_error_is_not_taken_for_a_missing_database(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    dock.update()
    stat = Path.stat

    def fails(path: Path, **options: bool) -> os.stat_result:
        if path == dock.path:
            raise OSError("I/O error")
        return stat(path, **options)

    with monkeypatch.context() as patched:
        patched.setattr(Path, "stat", fails)
        assert dock.run("restore") == 1

    assert not dock.is_old()


def test_two_databases_in_one_folder_have_copies_of_their_own(dock: Dock) -> None:
    other = dock.path.with_name("other.db")
    database = Database(other)
    database.migrate()
    database.close()

    assert feature.run(["make"], other, lambda _: None) == 0

    dock.update()
    assert dock.run("restore") == 0
    assert dock.devices() == ["tablet", "phone"]


def test_a_first_copy_is_durable_with_its_folder(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    synced: list[Path] = []
    monkeypatch.setattr(copy_files, "_sync", synced.append)

    assert dock.run("make") == 0

    assert synced[-2:] == [dock.versions, dock.versions.parent]


def test_the_log_of_an_earlier_database_is_not_given_to_the_next_one(dock: Dock) -> None:
    log = dock.replaced.with_name("replaced.db-wal")
    dock.replaced.write_bytes(b"broken" * 1000)
    log.write_bytes(b"changes")
    dock.update()

    assert dock.run("restore") == 0
    assert dock.run("restore") == 0

    assert all(path.read_bytes() != b"changes" for path in dock.versions.iterdir())
    with closing(sqlite3.connect(dock.replaced)) as conn:
        assert conn.execute("SELECT count(*) FROM newer").fetchone() == (0,)


def test_a_new_copy_does_not_take_over_the_log_of_an_earlier_one(dock: Dock) -> None:
    writer = sqlite3.connect(dock.copy)
    writer.execute("PRAGMA journal_mode = WAL")
    writer.execute("DELETE FROM connected_devices")
    writer.commit()
    log = dock.copy.with_name("before-update.db-wal")
    left = log.read_bytes()
    assert left
    writer.close()
    log.write_bytes(left)

    assert dock.run("make") == 0
    dock.update()
    assert dock.run("restore") == 0
    assert dock.devices() == ["tablet", "phone"]


def test_a_failed_read_or_a_busy_log_is_no_reason_to_replace_the_database(dock: Dock) -> None:
    dock.update()
    copy = UpdateCopy(dock.path, busy_seconds=0)
    with closing(sqlite3.connect(dock.path)) as reader:
        reader.execute("BEGIN")
        reader.execute("SELECT count(*) FROM newer").fetchone()
        with pytest.raises(RuntimeError, match="cannot be used alone"):
            copy.restore()
    with closing(sqlite3.connect(dock.path)) as holder:
        holder.execute("PRAGMA locking_mode = EXCLUSIVE")
        holder.execute("INSERT INTO newer VALUES ('later')")
        with pytest.raises(RuntimeError, match="locked"):
            copy.restore()
    assert not dock.is_old()


def test_a_missing_or_broken_copy_never_replaces_the_database(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.update()
    dock.copy.write_bytes(b"broken" * 1000)
    assert dock.run("restore") == 1
    assert "is damaged" in capsys.readouterr().err
    dock.copy.unlink()
    assert dock.run("restore") == 1
    assert "has no copy to put back" in capsys.readouterr().err
    assert not dock.is_old()


def test_a_copy_with_a_damaged_page_never_replaces_the_database(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    _damage_table(dock.copy, "sessions")
    dock.update()
    assert dock.run("restore") == 1
    assert "damaged" in capsys.readouterr().err
    assert not dock.is_old()


def test_a_busy_list_of_devices_is_no_reason_to_turn_access_off(dock: Dock) -> None:
    class Busy(sqlite3.Connection):
        def execute(self, *_: object) -> sqlite3.Cursor:
            error = sqlite3.OperationalError("disk I/O error")
            error.sqlite_errorcode = sqlite3.SQLITE_IOERR
            raise error

    with (
        closing(sqlite3.connect(dock.path, factory=Busy)) as conn,
        pytest.raises(sqlite3.OperationalError),
    ):
        keep_only_current_access(dock.copy, conn)
    assert dock.devices() == ["tablet", "phone"]


def test_a_linked_database_is_replaced_where_it_is(dock: Dock, tmp_path: Path) -> None:
    dock.update()
    real, dock.path = dock.path, tmp_path / "linked" / "dock.db"
    dock.path.parent.mkdir()
    dock.path.symlink_to(real)

    assert dock.run("restore") == 0

    assert dock.path.is_symlink()
    dock.path = real
    assert dock.is_old()


def test_an_empty_copy_replaces_neither_a_broken_nor_a_missing_database(dock: Dock) -> None:
    dock.copy.write_bytes(b"")
    dock.path.write_bytes(b"broken" * 1000)
    assert dock.run("restore") == 1
    assert dock.path.read_bytes() == b"broken" * 1000
    dock.path.unlink()
    assert dock.run("restore") == 1
    assert not dock.path.exists()


def test_a_damaged_or_empty_database_without_its_copy_is_not_kept(dock: Dock) -> None:
    dock.copy.unlink()
    assert dock.run("restore") == 0
    _damage_table(dock.path, "sessions")
    assert dock.run("restore") == 1
    dock.path.write_bytes(b"")
    assert dock.run("restore") == 1


def test_a_restore_that_was_cut_off_is_not_forgotten_without_its_copy(dock: Dock) -> None:
    dock.replaced.hardlink_to(dock.path)
    assert dock.run("make") == 1
    dock.copy.unlink()

    assert dock.run("restore") == 1


def test_a_damaged_database_does_not_replace_the_copy_before(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    kept = dock.copy.read_bytes()
    _damage_table(dock.path, "sessions")

    assert dock.run("make") == 1

    assert "damaged" in capsys.readouterr().err
    assert dock.copy.read_bytes() == kept


def test_a_restore_that_replaces_nothing_leaves_the_kind_of_log(dock: Dock) -> None:
    def journal_mode() -> str:
        with closing(sqlite3.connect(dock.path)) as conn:
            return str(conn.execute("PRAGMA journal_mode").fetchone()[0])

    assert journal_mode() == "wal"
    assert dock.run("restore") == 0
    assert journal_mode() == "wal"
    dock.update()
    _damage_table(dock.copy, "sessions")
    assert dock.run("restore") == 1
    assert journal_mode() == "wal"


def test_the_log_of_a_missing_database_is_not_removed(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.path.unlink()
    log = dock.path.with_name("dock.db-wal")
    log.write_bytes(b"changes")

    assert dock.run("restore") == 1

    assert "its log is still there" in capsys.readouterr().err
    assert log.read_bytes() == b"changes"
    assert not dock.path.exists()


def test_no_copy_is_made_without_a_database(tmp_path: Path) -> None:
    assert feature.run(["make"], tmp_path / "none.db", lambda _: None) == 1
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("action", ["make", "restore"])
def test_a_database_in_use_is_left_alone(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, action: str
) -> None:
    dock.update()
    before = dock.copy.read_bytes()
    monkeypatch.setattr("sys.argv", ["nightdokk", "update-copy", action])
    monkeypatch.setenv("NIGHTDOKK_DB_PATH", str(dock.path))
    output = StringIO()
    with (
        lock_file(dock.path).open("w") as held,
        redirect_stderr(output),
        pytest.raises(SystemExit) as ended,
    ):
        fcntl.flock(held, fcntl.LOCK_EX)
        main()
    assert ended.value.code == 1
    assert f"Another Nightdokk is already using {dock.path}" in output.getvalue()
    assert not dock.is_old()
    assert dock.copy.read_bytes() == before
