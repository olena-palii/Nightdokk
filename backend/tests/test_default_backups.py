import shutil
import sqlite3
from contextlib import closing
from datetime import timedelta
from pathlib import Path
from threading import Event, Thread
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database, migration_directories, migration_files
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import Project, ProjectTheme
from nightdokk.core.ports import BackupFailedError
from support import GIT

_BEFORE = "202701010100_default_backups.sql"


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


@pytest.mark.parametrize(
    ("stored", "copies", "on"),
    [
        (0, (), True),
        (0, ("daily-2026-12-01.db",), False),
        (0, ("weekly-2026-W49.db",), False),
        (0, ("schema-006-1a2b3c4d.db",), True),
        (1, ("daily-2026-12-01.db",), True),
    ],
)
def test_an_older_installation_gets_backups_unless_its_owner_switched_them_off(
    tmp_path: Path, stored: int, copies: tuple[str, ...], on: bool
) -> None:
    _older_installation(tmp_path, auto_backup=stored)
    (tmp_path / "backups").mkdir()
    for name in copies:
        (tmp_path / "backups" / name).write_bytes(b"")

    assert _on(_client(tmp_path)) is on


def test_the_default_is_decided_only_once(tmp_path: Path) -> None:
    _older_installation(tmp_path, auto_backup=0)
    copy = tmp_path / "backups" / "daily-2026-12-01.db"
    copy.parent.mkdir()
    copy.write_bytes(b"")
    assert _on(_client(tmp_path)) is False

    copy.unlink()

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


def test_a_folder_that_cannot_be_read_decides_nothing_until_it_can(tmp_path: Path) -> None:
    _older_installation(tmp_path, auto_backup=0)
    upgraded = Database(tmp_path / "test.db")
    upgraded.migrate()
    upgraded.close()
    backups = tmp_path / "backups"
    backups.write_text("not a folder")

    client = _client(tmp_path)

    saved = client.get("/api/settings/backup").json()
    assert saved["auto_backup"] is False
    assert "could not be read" in saved["failure"]
    backups.unlink()
    backups.mkdir()
    (backups / "daily-2026-12-01.db").write_bytes(b"")
    again = _client(tmp_path).get("/api/settings/backup").json()
    assert again == {"auto_backup": False, "failure": None}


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


def test_an_owner_who_switched_backups_off_before_adding_a_project_keeps_them_off(
    tmp_path: Path,
) -> None:
    _older_installation(tmp_path, auto_backup=0)
    with closing(sqlite3.connect(tmp_path / "test.db")) as conn, conn:
        conn.execute("DELETE FROM projects")
    (tmp_path / "backups").mkdir()
    (tmp_path / "backups" / "daily-2026-12-01.db").write_bytes(b"")

    assert _on(_client(tmp_path)) is False


def test_a_failed_switch_on_stays_shown_when_the_default_is_decided_later(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _older_installation(tmp_path, auto_backup=0)
    upgraded = Database(tmp_path / "test.db")
    upgraded.migrate()
    upgraded.close()
    backups = tmp_path / "backups"
    backups.write_text("not a folder")
    client = _client(tmp_path)
    backups.unlink()
    backups.mkdir()
    (backups / "daily-2026-12-01.db").write_bytes(b"")

    def full_disk(repository: SqliteRetentionRepository, destination: Path) -> None:
        raise BackupFailedError("the disk is full")

    monkeypatch.setattr(SqliteRetentionRepository, "backup_to", full_disk)
    assert _turn_on(client)[0] == 503

    saved = _client(tmp_path).get("/api/settings/backup").json()

    assert saved == {"auto_backup": False, "failure": "the disk is full"}
