from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import Project, ProjectTheme
from nightdokk.core.ports import ProjectNotFoundError
from support import GIT


def _app(root: Path) -> FastAPI:
    return build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(root / "test.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=FakeExecutionNode(),
            providers={"codex": FakeProvider()},
            storage=SessionStorage(root / "sessions", root / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )


def test_auto_backup_is_on_from_the_start_and_off_stays_after_a_restart(tmp_path: Path) -> None:
    client = TestClient(_app(tmp_path))
    assert client.get("/api/settings/backup").json() == {"auto_backup": True, "failure": None}

    response = client.put("/api/settings/backup", json={"auto_backup": False})

    assert response.json() == {"auto_backup": False, "failure": None}
    restarted = TestClient(_app(tmp_path))
    assert restarted.get("/api/settings/backup").json() == {"auto_backup": False, "failure": None}


def test_turning_backups_on_makes_copies_at_once(tmp_path: Path) -> None:
    client = TestClient(_app(tmp_path))
    client.put("/api/settings/backup", json={"auto_backup": False})
    assert not (tmp_path / "backups").exists()

    response = client.put("/api/settings/backup", json={"auto_backup": True})

    assert response.json() == {"auto_backup": True, "failure": None}
    assert len(list((tmp_path / "backups").glob("daily-*.db"))) == 1
    assert len(list((tmp_path / "backups").glob("weekly-*.db"))) == 1
    restarted = TestClient(_app(tmp_path))
    assert restarted.get("/api/settings/backup").json() == {"auto_backup": True, "failure": None}


def test_auto_backup_can_be_turned_off_without_removing_copies(tmp_path: Path) -> None:
    client = TestClient(_app(tmp_path))
    client.put("/api/settings/backup", json={"auto_backup": True})

    client.put("/api/settings/backup", json={"auto_backup": False})

    assert client.get("/api/settings/backup").json() == {"auto_backup": False, "failure": None}
    assert len(list((tmp_path / "backups").glob("daily-*.db"))) == 1


def test_a_backup_setting_that_is_not_a_boolean_is_rejected(tmp_path: Path) -> None:
    client = TestClient(_app(tmp_path))

    response = client.put("/api/settings/backup", json={"auto_backup": "yes"})

    assert response.status_code == 422


def test_auto_backup_stays_off_when_the_first_copy_cannot_be_made(tmp_path: Path) -> None:
    client = TestClient(_app(tmp_path))
    client.put("/api/settings/backup", json={"auto_backup": False})
    (tmp_path / "backups").write_text("not a folder")

    response = client.put("/api/settings/backup", json={"auto_backup": True})

    assert response.status_code == 503
    assert "backup folder" in response.json()["detail"]
    saved = client.get("/api/settings/backup").json()
    assert saved["auto_backup"] is False
    assert "backup folder" in saved["failure"]


def test_turning_backups_on_again_the_same_day_copies_what_changed_meanwhile(
    tmp_path: Path,
) -> None:
    client = TestClient(_app(tmp_path))
    client.put("/api/settings/backup", json={"auto_backup": True})
    client.put("/api/settings/backup", json={"auto_backup": False})
    project = Project(
        id=uuid4(),
        name="added while off",
        repo_path=tmp_path,
        theme=ProjectTheme(accent_color="#20a890", background_style="tint"),
        created_at=FakeClock().now(),
    )
    SqliteProjectRepository(Database(tmp_path / "test.db")).create_project(project)

    client.put("/api/settings/backup", json={"auto_backup": True})

    daily = next((tmp_path / "backups").glob("daily-*.db"))
    weekly = next((tmp_path / "backups").glob("weekly-*.db"))
    assert SqliteProjectRepository(Database(daily)).get_project(project.id) == project
    with pytest.raises(ProjectNotFoundError):
        SqliteProjectRepository(Database(weekly)).get_project(project.id)


def test_no_default_theme_until_one_is_saved_and_it_stays_after_a_restart(tmp_path: Path) -> None:
    client = TestClient(_app(tmp_path))
    assert client.get("/api/settings/theme").json() == {"default_theme": None}

    response = client.put("/api/settings/theme", json={"default_theme": "signal"})

    assert response.json() == {"default_theme": "signal"}
    restarted = TestClient(_app(tmp_path))
    assert restarted.get("/api/settings/theme").json() == {"default_theme": "signal"}
    assert restarted.get("/api/settings/backup").json() == {"auto_backup": True, "failure": None}


@pytest.mark.parametrize("name", ["", "Shift log", "a" * 65, 3])
def test_a_default_theme_that_is_not_a_theme_name_is_rejected(tmp_path: Path, name: object) -> None:
    client = TestClient(_app(tmp_path))

    response = client.put("/api/settings/theme", json={"default_theme": name})

    assert response.status_code == 422
    assert client.get("/api/settings/theme").json() == {"default_theme": None}
