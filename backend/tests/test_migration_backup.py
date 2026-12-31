import hashlib
import os
import re
import shutil
import sqlite3
import subprocess
import textwrap
from pathlib import Path
from uuid import uuid4

import pytest

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.database import Database, migration_directories, migration_files
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from support import GIT, create_session

GUIDE = Path(__file__).parents[2] / "docs" / "development.md"


def copy_name(directory_files: list[Path]) -> str:
    names = sorted(path.name for path in directory_files)
    digest = hashlib.sha256("".join(f"{name}\n" for name in names).encode()).hexdigest()[:8]
    return f"schema-{names[-1].split('_', 1)[0]}-{digest}.db"


CURRENT = copy_name(migration_files(migration_directories()))


def update_with(tmp_path: Path, migrations: dict[str, str]) -> tuple[Path, ...]:
    folder = tmp_path / "update"
    folder.mkdir()
    for name, sql in migrations.items():
        (folder / f"{name}.sql").write_text(sql)
    return (*migration_directories(), folder)


def test_after_a_failed_migration_the_old_version_starts_with_the_copy(tmp_path: Path) -> None:
    path = tmp_path / "dock.db"
    database = Database(path)
    database.migrate()
    first = create_session(database, tmp_path)
    identifier = uuid4()
    second = first.validated_copy(id=identifier, branch_name=f"nightdokk/{identifier}")
    SqliteSessionRepository(database).create_session(second)
    sessions = [first, second]
    update = update_with(
        tmp_path,
        {
            "299901010000_drop": "DELETE FROM sessions;",
            "299901010001_broken": "INSERT INTO missing_table VALUES (1);",
        },
    )

    copy = database.copy_before_update(tmp_path / "backups", update)
    with pytest.raises(sqlite3.OperationalError, match="missing_table"):
        database.migrate(update)

    assert copy is not None
    assert copy == tmp_path / "backups" / CURRENT
    for suffix in ("-wal", "-shm"):
        path.with_name(path.name + suffix).unlink(missing_ok=True)
    shutil.copyfile(copy, path)
    restored = Database(path)
    assert restored.copy_before_update(tmp_path / "backups") is None
    assert restored.migrate() == []
    repository = SqliteSessionRepository(restored)
    assert [repository.get_session(session.id) for session in sessions] == sessions


def test_no_copy_without_pending_migrations_or_for_a_new_database(tmp_path: Path) -> None:
    database = Database(tmp_path / "dock.db")

    assert database.copy_before_update(tmp_path / "backups") is None
    assert list(tmp_path.iterdir()) == []
    database.migrate()
    assert database.copy_before_update(tmp_path / "backups") is None
    assert not (tmp_path / "backups").exists()


def test_a_late_merged_older_migration_does_not_overwrite_the_earlier_copy(
    tmp_path: Path,
) -> None:
    database = Database(tmp_path / "dock.db")
    database.migrate()
    newer = update_with(tmp_path, {"299901011200_newer": "CREATE TABLE newer (id TEXT);"})
    first = database.copy_before_update(tmp_path / "backups", newer)
    database.migrate(newer)
    (tmp_path / "update" / "299901011100_older.sql").write_text("CREATE TABLE older (id TEXT);")
    second = database.copy_before_update(tmp_path / "backups", newer)
    database.migrate(newer)

    assert first is not None and second is not None
    assert first != second
    assert Database(first).migrate() == []
    assert Database(second).migrate(newer) == ["299901011100_older.sql"]


def test_the_documented_commands_name_the_copy_of_the_old_version(tmp_path: Path) -> None:
    release = tmp_path / "release" / "engine" / "migrations"
    release.mkdir(parents=True)
    for migration in migration_files(migration_directories()):
        shutil.copy(migration, release)
    (release / "299901010000_released.sql").write_text("SELECT 1;")
    subprocess.run([GIT, "init", "-q", str(tmp_path / "release")], check=True)
    subprocess.run([GIT, "add", "."], cwd=tmp_path / "release", check=True)
    section = GUIDE.read_text().split("## Restoring the database after an update")[1]
    block = re.search(r"```sh\n(\s*names=.*?)```", section, re.DOTALL)
    assert block is not None
    database = Database(tmp_path / "dock.db")
    database.migrate((release,))
    (tmp_path / "update").mkdir()
    (tmp_path / "update" / "299901010001_next.sql").write_text("SELECT 1;")

    printed = subprocess.run(
        ["/bin/sh", "-c", textwrap.dedent(block.group(1))],
        cwd=tmp_path / "release",
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    copy = database.copy_before_update(tmp_path / "backups", (release, tmp_path / "update"))

    assert copy is not None
    assert copy.name == "schema-{}-{}.db".format(*printed)


def test_keeps_the_three_newest_copies_and_other_backups(tmp_path: Path) -> None:
    backups = tmp_path / "backups"
    backups.mkdir()
    for age, name in enumerate(
        (
            "schema-002-00000000.db",
            "schema-001-00000000.db",
            "schema-003-00000000.db",
        ),
        start=1,
    ):
        (backups / name).touch()
        os.utime(backups / name, (1000 - age, 1000 - age))
    (backups / "daily-2026-12-20.db").touch()
    (backups / "schema-004-00000000.db").mkdir()
    database = Database(tmp_path / "dock.db")
    database.migrate()

    database.copy_before_update(backups, update_with(tmp_path, {"299901010000_new": "SELECT 1;"}))

    assert sorted(path.name for path in backups.iterdir()) == [
        "daily-2026-12-20.db",
        "schema-001-00000000.db",
        "schema-002-00000000.db",
        "schema-004-00000000.db",
        CURRENT,
    ]


def test_the_control_plane_copies_the_database_before_updating_it(tmp_path: Path) -> None:
    older = tmp_path / "older"
    older.mkdir()
    *released, _ = migration_files(migration_directories())
    for migration in released:
        shutil.copy(migration, older)
    Database(tmp_path / "dock.db").migrate((older,))

    build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(tmp_path / "dock.db", tmp_path / "copies"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=FakeExecutionNode(),
            providers={"codex": FakeProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )

    assert [path.name for path in (tmp_path / "copies").iterdir()] == [copy_name(released)]
