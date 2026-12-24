import hashlib
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest

from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository, SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.models import ConfigSnapshot, Project, ProjectTheme
from nightdokk.core.ports import (
    DuplicateProjectNameError,
    ProjectNotFoundError,
    SnapshotNotFoundError,
)

NOW = datetime(2026, 12, 11, 12, 0, 0, tzinfo=UTC)


def _migrated_db(tmp_path: Path) -> Database:
    db = Database(tmp_path / "test.db")
    db.migrate()
    return db


def test_project_create_get_list_and_delete_round_trip(tmp_path: Path) -> None:
    db = _migrated_db(tmp_path)
    repo = SqliteProjectRepository(db)

    p1 = Project(
        id=uuid4(),
        name="zeta",
        repo_path=Path("/tmp/zeta"),
        worktrees_root=None,
        default_branch="main",
        theme=ProjectTheme(),
        created_at=NOW,
    )
    p2 = Project(
        id=uuid4(),
        name="alpha",
        repo_path=Path("/tmp/alpha"),
        worktrees_root=Path("/tmp/alpha-worktrees"),
        default_branch="develop",
        theme=ProjectTheme(accent_color="#10B981", background_style="tint", badge_icon="terminal"),
        created_at=NOW,
    )
    p3 = Project(
        id=uuid4(),
        name="later",
        repo_path=Path("/tmp/later"),
        worktrees_root=None,
        default_branch="main",
        theme=ProjectTheme(accent_color="#F59E0B"),
        created_at=NOW + timedelta(seconds=10),
    )

    repo.create_project(p1)
    repo.create_project(p2)
    repo.create_project(p3)

    assert repo.get_project(p1.id) == p1
    assert repo.get_project(p2.id) == p2
    assert repo.list_projects() == [p2, p1, p3]

    repo.delete_project(p1.id)
    with pytest.raises(ProjectNotFoundError) as exc_info:
        repo.get_project(p1.id)
    assert exc_info.value.project_id == p1.id


def test_duplicate_project_name_raises_domain_error(tmp_path: Path) -> None:
    db = _migrated_db(tmp_path)
    repo = SqliteProjectRepository(db)

    first = Project(
        id=uuid4(),
        name="nightdokk",
        repo_path=Path("/tmp/repo-one"),
        created_at=NOW,
    )
    second = Project(
        id=uuid4(),
        name="nightdokk",
        repo_path=Path("/tmp/repo-two"),
        created_at=NOW + timedelta(seconds=1),
    )
    repo.create_project(first)

    with pytest.raises(DuplicateProjectNameError) as exc_info:
        repo.create_project(second)
    assert exc_info.value.name == "nightdokk"


def test_missing_project_raises_not_found(tmp_path: Path) -> None:
    db = _migrated_db(tmp_path)
    repo = SqliteProjectRepository(db)
    missing_id = uuid4()

    with pytest.raises(ProjectNotFoundError) as get_exc:
        repo.get_project(missing_id)
    assert get_exc.value.project_id == missing_id

    with pytest.raises(ProjectNotFoundError) as del_exc:
        repo.delete_project(missing_id)
    assert del_exc.value.project_id == missing_id


def test_snapshot_deduplicates_by_sha256_and_missing_raises(tmp_path: Path) -> None:
    db = _migrated_db(tmp_path)
    repo = SqliteSnapshotRepository(db)

    payload = '{"provider":"claude","model":"sonnet"}'
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()

    snap1 = ConfigSnapshot(
        id=uuid4(),
        kind="session",
        sha256=digest,
        payload_json=payload,
        created_at=NOW,
    )
    snap2 = ConfigSnapshot(
        id=uuid4(),
        kind="session",
        sha256=digest,
        payload_json=payload,
        created_at=NOW + timedelta(minutes=5),
    )

    saved1 = repo.save_or_get_snapshot(snap1)
    saved2 = repo.save_or_get_snapshot(snap2)

    assert saved1 == snap1
    assert saved2.id == snap1.id
    assert repo.get_snapshot(snap1.id) == snap1

    missing_id = uuid4()
    with pytest.raises(SnapshotNotFoundError) as exc_info:
        repo.get_snapshot(missing_id)
    assert exc_info.value.snapshot_id == missing_id
