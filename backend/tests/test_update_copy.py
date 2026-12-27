import fcntl
import os
import sqlite3
import subprocess
import sys
from contextlib import closing, redirect_stderr
from datetime import UTC, datetime, timedelta
from io import StringIO
from pathlib import Path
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
        self.folder = folder
        self.path = folder / "data" / "dock.db"
        self.versions = self.path.with_name("dock.db.versions")
        self.copy = self.versions / "before-update.db"
        self.replaced = self.versions / "replaced.db"
        database = Database(self.path)
        database.migrate()
        self.session = create_session(database, folder)
        store = SqliteRemoteAccessStore(database)
        store.turn_on(NetworkAddress("192.168.1.2", 5180))
        for token, name in ((b"a" * 32, "tablet"), (b"b" * 32, "phone")):
            store.add(token, Device(uuid4(), name, NOW, NOW, NOW + timedelta(days=30), NOW))
        database.close()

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
    assert not dock.copy.exists()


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


def test_damage_outside_the_list_of_devices_turns_access_off_too(dock: Dock) -> None:
    dock.update()
    _damage_table(dock.path, "schema_migrations")

    assert dock.run("restore") == 0

    assert dock.is_old()
    assert dock.devices() == []
    assert not dock.access_is_on()


def test_a_damaged_database_that_is_read_is_not_replaced(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.update()
    dock.change("INSERT INTO newer VALUES ('one')")
    _damage_table(dock.path, "schema_migrations")
    with closing(sqlite3.connect(dock.path)) as writer, closing(sqlite3.connect(dock.path)) as conn:
        conn.execute("BEGIN")
        conn.execute("SELECT count(*) FROM newer").fetchone()
        writer.execute("INSERT INTO newer VALUES ('two')")
        writer.commit()
        with pytest.raises(RuntimeError, match="in use"):
            UpdateCopy(dock.path, busy_seconds=0).restore()
    assert not dock.is_old()


_READER = """
import sqlite3, sys
conn = sqlite3.connect(sys.argv[1])
conn.execute("BEGIN")
conn.execute("SELECT count(*) FROM newer").fetchone()
print("reading", flush=True)
sys.stdin.read()
"""


def test_a_reader_is_noticed_also_when_the_whole_database_is_damaged(dock: Dock) -> None:
    dock.update()
    command = (sys.executable, "-c", _READER, str(dock.path))
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as reader:
        assert reader.stdout is not None
        assert reader.stdout.readline() == b"reading\n"
        with dock.path.open("r+b") as file:
            file.write(b"broken" * 20)
        with pytest.raises(RuntimeError, match="in use"):
            UpdateCopy(dock.path, busy_seconds=0).restore()
        reader.communicate()

    assert dock.run("restore") == 0
    assert dock.is_old()


@pytest.mark.parametrize("name", ["before-update.db", "replaced.db"])
def test_a_linked_copy_is_refused_and_its_database_stays(dock: Dock, name: str) -> None:
    dock.update()
    other = dock.path.with_name("other.db")
    other.write_bytes(dock.copy.read_bytes())
    linked = dock.versions / name
    linked.unlink(missing_ok=True)
    linked.symlink_to(other)
    before = other.read_bytes()

    assert [dock.run("make"), dock.run("restore")] == [1, 1]

    assert other.read_bytes() == before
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


def test_a_repeated_restore_keeps_the_log_that_was_already_put_aside(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    dock.path.write_bytes(b"broken" * 1000)
    replace = Path.replace

    def cut_off_at_the_copy(source: Path, target: Path) -> None:
        if source == dock.copy:
            raise OSError("cut off")
        replace(source, target)

    with monkeypatch.context() as patched:
        patched.setattr(Path, "replace", cut_off_at_the_copy)
        assert dock.run("restore") == 1
    kept_log = dock.replaced.with_name("replaced.db-wal")
    kept_log.write_bytes(b"log")
    assert dock.run("restore") == 0
    assert dock.is_old()
    assert dock.replaced.read_bytes() == b"broken" * 1000
    assert kept_log.read_bytes() == b"log"


@pytest.mark.parametrize("step", ["link", "replace", "replaced"])
def test_a_restore_that_was_cut_off_can_be_repeated(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, step: str
) -> None:
    dock.update()
    dock.change("DELETE FROM connected_devices WHERE name = 'tablet'")

    def cut_off(*_: object) -> None:
        raise OSError("cut off")

    with monkeypatch.context() as patched:
        if step == "replaced":
            replace = Path.replace

            def replace_and_cut_off(source: Path, target: Path) -> None:
                replace(source, target)
                if source == dock.copy:
                    cut_off()

            patched.setattr(Path, "replace", replace_and_cut_off)
        else:
            patched.setattr(*{"link": (os, "link"), "replace": (Path, "replace")}[step], cut_off)
        assert dock.run("restore") == 1

    assert dock.path.exists()
    assert dock.copy.exists() == (step != "replaced")
    assert dock.is_old() == (step == "replaced")
    assert dock.run("restore") == 0
    assert dock.is_old()
    assert dock.devices() == ["phone"]


def test_the_copy_and_the_restored_database_are_for_the_owner_only(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    dock.path.chmod(0o644)
    pending = dock.versions / "before-update.db.pending"
    seen: list[int] = []
    backup_to = Database.backup_to

    def look_and_back_up(database: Database, target: Path) -> None:
        seen.append(pending.stat().st_mode & 0o777)
        backup_to(database, target)

    monkeypatch.setattr(Database, "backup_to", look_and_back_up)
    assert dock.run("make") == 0
    dock.copy.chmod(0o644)
    dock.update()
    assert dock.run("restore") == 0

    assert seen == [0o600]
    assert dock.path.stat().st_mode & 0o777 == 0o600


@pytest.mark.parametrize("action", ["make", "restore"])
@pytest.mark.parametrize("name", ["dock.db", "before-update.db"])
def test_the_database_of_another_user_is_left_alone(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, action: str, name: str
) -> None:
    dock.update()
    stat = Path.stat

    def with_another_owner(path: Path, **options: bool) -> os.stat_result:
        found = stat(path, **options)
        if path.name != name:
            return found
        return os.stat_result((*found[:4], found.st_uid + 1, *found[5:]))

    monkeypatch.setattr(Path, "stat", with_another_owner)

    copy = UpdateCopy(dock.path)
    with pytest.raises(RuntimeError, match=f"{name} belongs to another user"):
        {"make": copy.make, "restore": copy.restore}[action]()

    assert not dock.is_old()


def test_a_log_is_written_through_to_the_disk_before_it_is_emptied(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    dock.update()
    modes: list[int] = []

    def look(conn: sqlite3.Connection) -> None:
        modes.append(conn.execute("PRAGMA fullfsync").fetchone()[0])

    monkeypatch.setattr(copy_files, "_fold_the_log", look)
    assert dock.run("restore") == 0

    assert modes == [1, 1]


def test_a_first_copy_is_durable_with_its_folder(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    synced: list[Path] = []
    monkeypatch.setattr(copy_files, "_sync", synced.append)

    assert dock.run("make") == 0

    assert synced[-2:] == [dock.versions, dock.versions.parent]


@pytest.mark.parametrize("step", ["link", "logs", "rename"])
def test_a_restore_that_fails_keeps_the_database_replaced_before(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, step: str
) -> None:
    with closing(sqlite3.connect(dock.replaced)) as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("CREATE TABLE earlier (id TEXT)")
        conn.commit()
        log = dock.replaced.with_name("replaced.db-wal")
        left = {path: path.read_bytes() for path in (dock.replaced, log)}
    for path, content in left.items():
        path.write_bytes(content)
    dock.update()
    replace = Path.replace

    def cut_off(*_: object) -> None:
        raise OSError("cut off")

    unlink = Path.unlink

    def cut_off_at_its_logs(path: Path, missing_ok: bool = False) -> None:
        if path.name == "replaced.db-shm":
            cut_off()
        unlink(path, missing_ok=missing_ok)

    def cut_off_at_the_replaced(source: Path, target: Path) -> None:
        if target == dock.replaced:
            cut_off()
        replace(source, target)

    with monkeypatch.context() as patched:
        if step == "link":
            patched.setattr(os, "link", cut_off)
        elif step == "logs":
            patched.setattr(Path, "unlink", cut_off_at_its_logs)
        else:
            patched.setattr(Path, "replace", cut_off_at_the_replaced)
        assert dock.run("restore") == 1

    with closing(sqlite3.connect(dock.replaced)) as conn:
        assert conn.execute("SELECT count(*) FROM earlier").fetchone() == (0,)


def test_the_log_of_a_damaged_replaced_database_is_kept_until_the_next_one(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    log = dock.replaced.with_name("replaced.db-wal")
    dock.replaced.write_bytes(b"broken" * 1000)
    log.write_bytes(b"changes")
    dock.update()
    replace = Path.replace

    def end_at_the_replaced(source: Path, target: Path) -> None:
        if target == dock.replaced:
            raise KeyboardInterrupt
        replace(source, target)

    with monkeypatch.context() as patched:
        patched.setattr(Path, "replace", end_at_the_replaced)
        for _ in range(2):
            with pytest.raises(KeyboardInterrupt):
                dock.run("restore")
    assert dock.run("make") == 0

    assert dock.replaced.read_bytes() == b"broken" * 1000
    assert log.read_bytes() == b"changes"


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


def test_what_a_killed_version_left_in_its_log_is_kept_aside(dock: Dock) -> None:
    dock.update()
    with closing(sqlite3.connect(dock.path)) as other, closing(sqlite3.connect(dock.path)) as conn:
        other.execute("SELECT count(*) FROM newer").fetchone()
        conn.execute("INSERT INTO newer VALUES ('late')")
        conn.commit()
        log = dock.path.with_name("dock.db-wal")
        left = {path: path.read_bytes() for path in (dock.path, log)}
    assert left[log]
    for path, content in left.items():
        path.write_bytes(content)
    assert dock.run("restore") == 0
    with closing(sqlite3.connect(dock.replaced)) as conn:
        assert conn.execute("SELECT id FROM newer").fetchall() == [("late",)]


def test_a_failed_read_or_a_busy_log_is_no_reason_to_replace_the_database(dock: Dock) -> None:
    dock.update()
    copy = UpdateCopy(dock.path, busy_seconds=0)
    with closing(sqlite3.connect(dock.path)) as reader:
        reader.execute("BEGIN")
        reader.execute("SELECT count(*) FROM newer").fetchone()
        with pytest.raises(RuntimeError, match="in use"):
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
    assert "cannot be read" in capsys.readouterr().err
    dock.copy.unlink()
    assert dock.run("restore") == 1
    assert "is missing" in capsys.readouterr().err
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


def test_a_folder_of_copies_that_is_a_link_is_refused(
    dock: Dock, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    kept = dock.copy.read_bytes()
    dock.path = dock.path.rename(dock.path.with_name("other.db"))
    dock.path.with_name("other.db.versions").symlink_to(dock.versions)

    assert [dock.run("make"), dock.run("restore")] == [1, 1]

    assert "is a link" in capsys.readouterr().err
    assert dock.copy.read_bytes() == kept


@pytest.mark.parametrize("folds", [True, False])
def test_a_cut_after_the_log_was_put_aside_brings_no_device_back(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, folds: bool
) -> None:
    log = dock.path.with_name("dock.db-wal")
    with closing(sqlite3.connect(dock.path)) as reader:
        place = _place_of("sessions", reader)
        dock.update()
        dock.change("DELETE FROM connected_devices WHERE name = 'tablet'")
        left = {path: path.read_bytes() for path in (dock.path, log)}
    for path, content in left.items():
        path.write_bytes(content)
    assert left[log]
    _damage_at(dock.path, place)
    without_the_log = dock.path.read_bytes()
    kept_log = dock.replaced.with_name("replaced.db-wal")
    kept_at_the_cut: list[bytes] = []
    replace = Path.replace

    def cut_off_at_the_copy(source: Path, target: Path) -> None:
        if source == dock.copy:
            kept_at_the_cut.append(kept_log.read_bytes())
            raise OSError("cut off")
        replace(source, target)

    def leave_the_log(_: sqlite3.Connection) -> None:
        return None

    with monkeypatch.context() as patched:
        patched.setattr(Path, "replace", cut_off_at_the_copy)
        if not folds:
            patched.setattr(copy_files, "_fold_the_log", leave_the_log)
        assert dock.run("restore") == 1
    if not folds:
        dock.path.write_bytes(without_the_log)
        assert kept_at_the_cut[0]
        kept_log.write_bytes(kept_at_the_cut[0])

    assert dock.run("make") == 1
    assert dock.run("restore") == 0
    assert dock.is_old()
    assert dock.devices() == []
    assert not dock.access_is_on()
    with closing(sqlite3.connect(dock.replaced)) as conn:
        assert conn.execute("SELECT name FROM connected_devices").fetchall() == [("phone",)]


def test_an_empty_copy_replaces_neither_a_broken_nor_a_missing_database(dock: Dock) -> None:
    dock.copy.write_bytes(b"")
    dock.path.write_bytes(b"broken" * 1000)
    assert dock.run("restore") == 1
    assert dock.path.read_bytes() == b"broken" * 1000
    dock.path.unlink()
    assert dock.run("restore") == 1
    assert not dock.path.exists()


def test_a_damaged_database_is_not_reported_as_kept(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    dock.change("DELETE FROM connected_devices WHERE name = 'tablet'")
    _damage_table(dock.path, "sessions")

    assert dock.run("restore") == 1

    assert f"Its copy: {dock.copy}" in capsys.readouterr().err
    assert dock.devices() == ["phone"]


def test_a_damaged_or_empty_database_without_its_copy_is_not_kept(dock: Dock) -> None:
    dock.copy.unlink()
    assert dock.run("restore") == 0
    _damage_table(dock.path, "sessions")
    assert dock.run("restore") == 1
    dock.path.write_bytes(b"")
    assert dock.run("restore") == 1


def test_a_restore_that_was_cut_off_is_not_forgotten_without_its_copy(dock: Dock) -> None:
    dock.replaced.hardlink_to(dock.path)
    dock.copy.unlink()

    assert dock.run("restore") == 1


def test_a_copy_that_cannot_be_published_leaves_the_one_before_with_its_log(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    with closing(sqlite3.connect(dock.copy)) as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("DELETE FROM connected_devices")
        conn.commit()
        log = dock.copy.with_name("before-update.db-wal")
        left = {path: path.read_bytes() for path in (dock.copy, log)}
    for path, content in left.items():
        path.write_bytes(content)

    def cut_off(*_: object) -> None:
        raise OSError("cut off")

    with monkeypatch.context() as patched:
        patched.setattr(Path, "replace", cut_off)
        assert dock.run("make") == 1

    with closing(sqlite3.connect(dock.copy)) as conn:
        assert conn.execute("SELECT count(*) FROM connected_devices").fetchone() == (0,)


def test_a_damaged_database_does_not_replace_the_copy_before(
    dock: Dock, capsys: pytest.CaptureFixture[str]
) -> None:
    kept = dock.copy.read_bytes()
    _damage_table(dock.path, "sessions")

    assert dock.run("make") == 1

    assert "damaged" in capsys.readouterr().err
    assert dock.copy.read_bytes() == kept


def test_a_disk_error_is_not_taken_for_a_missing_database(
    dock: Dock, monkeypatch: pytest.MonkeyPatch
) -> None:
    dock.update()
    stat = Path.stat
    synced: list[Path] = []
    failed: list[Path] = []

    def fails_after_the_copy_is_ready(path: Path, **options: bool) -> os.stat_result:
        if path == dock.path and synced:
            failed.append(path)
            raise OSError("I/O error")
        return stat(path, **options)

    with monkeypatch.context() as patched:
        patched.setattr(copy_files, "_sync", synced.append)
        patched.setattr(Path, "stat", fails_after_the_copy_is_ready)
        assert dock.run("restore") == 1

    assert synced == [dock.copy]
    assert failed == [dock.path]
    assert not dock.is_old()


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
@pytest.mark.parametrize(
    "name",
    [
        "dock.db",
        "before-update.db",
        "before-update.db.pending",
        "replaced.db",
        "replaced.db.pending",
    ],
)
def test_a_database_in_use_is_left_alone(
    dock: Dock, monkeypatch: pytest.MonkeyPatch, action: str, name: str
) -> None:
    dock.update()
    before = dock.copy.read_bytes()
    used = dock.path if name == dock.path.name else dock.versions / name
    monkeypatch.setattr("sys.argv", ["nightdokk", "update-copy", action])
    monkeypatch.setenv("NIGHTDOKK_DB_PATH", str(dock.path))
    output = StringIO()
    with (
        lock_file(used).open("w") as held,
        redirect_stderr(output),
        pytest.raises(SystemExit) as ended,
    ):
        fcntl.flock(held, fcntl.LOCK_EX)
        main()
    assert ended.value.code == 1
    assert f"Another Nightdokk is already using {used}" in output.getvalue()
    assert not dock.is_old()
    assert dock.copy.read_bytes() == before
