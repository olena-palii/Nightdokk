import shutil
import sqlite3
from collections.abc import Generator
from contextlib import AbstractContextManager, closing, contextmanager
from datetime import timedelta
from pathlib import Path
from threading import Event, Thread, current_thread
from uuid import NAMESPACE_URL, uuid4, uuid5

import pytest
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database, migration_directories, migration_files
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import Project, ProjectTheme
from nightdokk.core.ports import BackupFailedError
from support import GIT

_BEFORE = "202701010300_default_backups.sql"


def _client(root: Path, clock: FakeClock | None = None) -> TestClient:
    return TestClient(
        build_app(
            flags=FeatureFlags(),
            database=DatabaseFiles(root / "test.db"),
            git_binary=Path(GIT),
            runtime=SessionRuntime(
                execution=FakeExecutionNode(),
                providers={"codex": FakeProvider()},
                storage=SessionStorage(root / "sessions", root / "artifacts", 100, 4096),
                image="test-image",
                clock=clock or FakeClock(),
                connection=FakeConnection(),
                home=Path("/nonexistent-home"),
            ),
        )
    )


def _older_installation(root: Path, *, auto_backup: int) -> None:
    older = root / "older"
    older.mkdir()
    for file in migration_files(migration_directories()):
        if file.name < _BEFORE:
            shutil.copy(file, older)
    database = Database(root / "test.db")
    database.migrate([older])
    with database.write() as conn:
        conn.execute("UPDATE settings SET auto_backup = ?", (auto_backup,))
        conn.execute(
            """
            INSERT INTO nodes (id, name, transport, capabilities_json, status, created_at)
            VALUES (?, 'local', 'local', '["cpu"]', 'online', ?)
            """,
            (str(uuid5(NAMESPACE_URL, "nightdokk:local-execution-node")), "2026-12-25T00:00:00Z"),
        )
    SqliteProjectRepository(database).create_project(
        Project(
            id=uuid4(),
            name="kept",
            repo_path=root,
            theme=ProjectTheme(accent_color="#20a890", background_style="tint"),
            created_at=FakeClock().now(),
        )
    )
    database.close()


def _on(client: TestClient) -> bool:
    return client.get("/api/settings/backup").json()["auto_backup"]


@pytest.mark.parametrize("stored", [0, 1])
def test_an_older_installation_keeps_its_stored_setting(tmp_path: Path, stored: int) -> None:
    _older_installation(tmp_path, auto_backup=stored)

    assert _on(_client(tmp_path)) is bool(stored)


def test_an_older_installation_without_projects_is_not_taken_for_a_new_one(tmp_path: Path) -> None:
    _older_installation(tmp_path, auto_backup=0)
    with closing(sqlite3.connect(tmp_path / "test.db")) as conn, conn:
        conn.execute("DELETE FROM projects")

    assert _on(_client(tmp_path)) is False


def _damage(database: Path) -> None:
    with closing(sqlite3.connect(database)) as conn, conn:
        conn.execute("CREATE TABLE damaged (value INTEGER CHECK (value > 0))")
        conn.execute("PRAGMA ignore_check_constraints = ON")
        conn.execute("INSERT INTO damaged VALUES (-1)")


def _turn_on(client: TestClient) -> tuple[int, str]:
    response = client.put("/api/settings/backup", json={"auto_backup": True})
    return response.status_code, response.text


def _copies(folder: Path) -> dict[str, bytes]:
    return {path.name: path.read_bytes() for path in folder.iterdir()}


def test_a_copy_that_fails_the_check_replaces_and_removes_nothing(tmp_path: Path) -> None:
    clock = FakeClock()
    client = _client(tmp_path, clock)
    assert _turn_on(client)[0] == 200
    backups = tmp_path / "backups"
    for day in range(1, 8):
        (backups / f"daily-2026-11-0{day}.db").write_bytes(b"older")
    good = _copies(backups)
    _damage(tmp_path / "test.db")
    clock.offset = timedelta(days=1)

    status, said = _turn_on(client)

    assert status == 503
    assert "quick_check" in said
    assert _copies(backups) == good
    saved = client.get("/api/settings/backup").json()
    assert "quick_check: CHECK constraint failed in damaged" in saved["failure"]


def test_a_copy_that_fails_the_check_does_not_replace_the_one_of_today(tmp_path: Path) -> None:
    client = _client(tmp_path)
    _turn_on(client)
    client.put("/api/settings/backup", json={"auto_backup": False})
    good = _copies(tmp_path / "backups")
    _damage(tmp_path / "test.db")

    status, _ = _turn_on(client)

    assert status == 503
    assert _copies(tmp_path / "backups") == good
    assert _on(client) is False


@pytest.mark.parametrize("enabled", [True, False])
def test_a_shown_failure_ends_with_a_good_copy_or_with_switching_off(
    tmp_path: Path, enabled: bool
) -> None:
    client = _client(tmp_path)
    client.put("/api/settings/backup", json={"auto_backup": False})
    (tmp_path / "backups").write_text("not a folder")
    _turn_on(client)
    assert client.get("/api/settings/backup").json()["failure"] is not None
    (tmp_path / "backups").unlink()

    client.put("/api/settings/backup", json={"auto_backup": enabled})

    saved = client.get("/api/settings/backup").json()
    assert saved == {"auto_backup": enabled, "failure": None}


def test_a_new_installation_beside_old_copies_has_backups_on(tmp_path: Path) -> None:
    (tmp_path / "backups").mkdir()
    (tmp_path / "backups" / "daily-2026-12-01.db").write_bytes(b"")

    assert _on(_client(tmp_path)) is True


def test_switching_off_during_a_copy_that_fails_leaves_no_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    clock = FakeClock()
    client = _client(tmp_path, clock)
    copying, fail = Event(), Event()
    statuses: list[int] = []

    def slow_failure(repository: SqliteRetentionRepository, destination: Path) -> None:
        copying.set()
        assert fail.wait(10)
        raise BackupFailedError("the disk is full")

    def switch(enabled: bool) -> None:
        answer = client.put("/api/settings/backup", json={"auto_backup": enabled})
        statuses.append(answer.status_code)

    monkeypatch.setattr(SqliteRetentionRepository, "backup_to", slow_failure)
    copy = Thread(target=switch, args=(True,))
    copy.start()
    assert copying.wait(10)
    off = Thread(target=switch, args=(False,))
    off.start()
    off.join(1)

    fail.set()
    copy.join(10)
    off.join(10)

    assert sorted(statuses) == [200, 503]
    saved = client.get("/api/settings/backup").json()
    assert saved == {"auto_backup": False, "failure": None}


def test_a_copy_does_not_carry_the_failure_of_an_earlier_one(tmp_path: Path) -> None:
    client = _client(tmp_path)
    client.put("/api/settings/backup", json={"auto_backup": False})
    (tmp_path / "backups").write_text("not a folder")
    assert _turn_on(client)[0] == 503
    (tmp_path / "backups").unlink()

    assert _turn_on(client)[0] == 200

    for copy in (tmp_path / "backups").iterdir():
        with closing(sqlite3.connect(copy)) as conn:
            assert conn.execute("SELECT backup_failure FROM settings").fetchone() == (None,)


def test_a_switch_off_that_cannot_be_saved_keeps_the_failure_shown(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = _client(tmp_path)
    client.put("/api/settings/backup", json={"auto_backup": False})
    (tmp_path / "backups").write_text("not a folder")
    assert _turn_on(client)[0] == 503

    def full(repository: SqliteRetentionRepository, enabled: bool) -> None:
        raise sqlite3.OperationalError("disk full")

    monkeypatch.setattr(SqliteRetentionRepository, "set_auto_backup", full)
    with pytest.raises(sqlite3.OperationalError):
        client.put("/api/settings/backup", json={"auto_backup": False})

    assert client.get("/api/settings/backup").json()["failure"] is not None


def _read_only(database: Database) -> AbstractContextManager[sqlite3.Connection]:
    raise sqlite3.OperationalError("database or disk is full")


def test_a_failure_that_cannot_be_saved_is_still_shown_until_a_copy_succeeds(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = _client(tmp_path)
    client.put("/api/settings/backup", json={"auto_backup": False})
    (tmp_path / "backups").write_text("not a folder")

    with monkeypatch.context() as full:
        full.setattr(Database, "write", _read_only)
        assert _turn_on(client)[0] == 503
        shown = client.get("/api/settings/backup").json()["failure"]

    assert "could not be written" in shown
    (tmp_path / "backups").unlink()
    assert _turn_on(client)[0] == 200
    assert client.get("/api/settings/backup").json() == {"auto_backup": True, "failure": None}


def test_the_switch_and_the_failure_are_read_at_one_moment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = _client(tmp_path)
    connect = Database.connect
    opened: list[None] = []

    def counted(database: Database) -> AbstractContextManager[sqlite3.Connection]:
        opened.append(None)
        return connect(database)

    monkeypatch.setattr(Database, "connect", counted)
    client.get("/api/settings/backup")

    assert len(opened) == 1


def test_a_read_during_a_switch_off_does_not_mix_the_two_moments(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = Database(tmp_path / "test.db")
    database.migrate()
    repository = SqliteRetentionRepository(database)
    repository.set_auto_backup(True)
    with monkeypatch.context() as full:
        full.setattr(Database, "write", _read_only)
        repository.set_backup_failure("the disk is full")
    connect = Database.connect
    read, resume = Event(), Event()
    seen: list[tuple[bool, str | None]] = []

    @contextmanager
    def paused(database: Database) -> Generator[sqlite3.Connection]:
        with connect(database) as conn:
            yield conn
        if current_thread() is reader:
            read.set()
            assert resume.wait(10)

    monkeypatch.setattr(Database, "connect", paused)
    reader = Thread(target=lambda: seen.append(repository.backup_state()))
    reader.start()
    assert read.wait(10)
    switch = Thread(target=repository.set_auto_backup, args=(False,))
    switch.start()
    switch.join(0.2)

    resume.set()
    reader.join(10)
    switch.join(10)

    assert seen == [(True, "the disk is full")]
    assert repository.backup_state() == (False, None)


def test_a_first_start_that_was_interrupted_still_ends_with_backups_on(tmp_path: Path) -> None:
    older = tmp_path / "older"
    older.mkdir()
    for file in migration_files(migration_directories()):
        if file.name < _BEFORE:
            shutil.copy(file, older)
    interrupted = Database(tmp_path / "test.db")
    interrupted.migrate([older])
    interrupted.close()

    assert _on(_client(tmp_path)) is True
