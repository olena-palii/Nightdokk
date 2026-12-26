import sqlite3
from contextlib import closing
from pathlib import Path
from uuid import uuid4

import pytest

from nightdokk.adapters.sqlite.database import Database, migration_directories

EXPECTED_TABLES = {
    "nodes",
    "projects",
    "config_snapshots",
    "orchestrator_runs",
    "sessions",
    "run_tags",
    "run_heads",
    "run_commits",
    "events",
    "token_usage",
    "limit_windows",
    "artifacts",
}


RELEASED_MIGRATIONS = {
    "001_initial.sql",
    "002_nullable_token_usage_model.sql",
    "003_session_stream_offset.sql",
    "004_session_needs_graphics.sql",
    "005_session_pinned.sql",
    "006_session_branch_fetch.sql",
    "202612211200_orchestrator_run_failure.sql",
    "202612211358_settings.sql",
    "202612220132_session_stops.sql",
    "202612220210_run_tags.sql",
    "202612220310_run_commits.sql",
    "202612220725_turn_recovery.sql",
    "202612221000_session_question.sql",
    "202612221336_issues.sql",
    "202612221400_run_source_ref.sql",
    "202612250300_default_theme.sql",
    "202612250330_session_indexes.sql",
}


def test_pragmas_on_new_connection(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    with db.connect() as conn:
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        foreign_keys = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
        auto_vacuum = conn.execute("PRAGMA auto_vacuum;").fetchone()[0]
        synchronous = conn.execute("PRAGMA synchronous;").fetchone()[0]
        fullfsync = conn.execute("PRAGMA fullfsync;").fetchone()[0]

    assert str(journal_mode).lower() == "wal"
    assert foreign_keys == 1
    assert auto_vacuum == 2
    assert synchronous == 2
    assert fullfsync == 1


def test_the_next_query_reuses_an_idle_connection(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    with db.connect() as first, db.connect() as nested:
        assert nested is not first
    with db.connect() as later:
        assert later in (first, nested)


def test_uncommitted_changes_do_not_reach_the_next_query(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    with db.connect() as conn:
        conn.execute("CREATE TABLE notes (id INTEGER)")
        conn.execute("INSERT INTO notes VALUES (1)")
    with db.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0] == 0


def test_closing_leaves_the_whole_database_in_one_file(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    with db.connect() as conn:
        conn.execute("CREATE TABLE notes (id INTEGER)")

    db.close()

    alone = tmp_path / "alone.db"
    alone.write_bytes((tmp_path / "test.db").read_bytes())
    with closing(sqlite3.connect(alone)) as copy:
        assert copy.execute("SELECT COUNT(*) FROM notes").fetchone()[0] == 0


def test_a_query_that_ends_after_closing_closes_its_connection(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    with db.connect() as conn:
        db.close()
        conn.execute("SELECT 1")

    with pytest.raises(sqlite3.ProgrammingError, match="closed"):
        conn.execute("SELECT 1")


def test_a_released_migration_keeps_its_name(tmp_path: Path) -> None:
    assert set(Database(tmp_path / "test.db").migrate()) >= RELEASED_MIGRATIONS


def test_migrate_is_idempotent_and_creates_all_tables(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")

    db.migrate()

    assert db.migrate() == []

    with db.connect() as conn:
        rows = conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';"
        ).fetchall()
    table_names = {str(row["name"]) for row in rows}
    assert EXPECTED_TABLES.issubset(table_names)


def test_feature_migration_applies_to_an_existing_database(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    old = db.migrate(migration_directories()[:1])
    feature = tmp_path / "features" / "notes" / "migrations"
    feature.mkdir(parents=True)
    (feature / "202612151200_notes.sql").write_text(
        "CREATE TABLE notes (id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id));"
    )
    (feature / "202612141200_note_tags.sql").write_text("CREATE TABLE note_tags (tag TEXT);")

    applied = db.migrate((*migration_directories()[:1], feature))

    assert applied == ["202612141200_note_tags.sql", "202612151200_notes.sql"]
    assert old[-1] > applied[-1]
    assert db.migrate((*migration_directories()[:1], feature)) == []
    with db.connect() as conn:
        names = [str(row["name"]) for row in conn.execute("SELECT name FROM schema_migrations")]
        conn.execute("SELECT id, project_id FROM notes").fetchall()
    assert sorted(names) == sorted([*old, *applied])


@pytest.mark.parametrize(
    "name", ["007_session_more.sql", "20261215_short_date.sql", "202612151200-Bad.sql"]
)
def test_rejects_migration_names_that_do_not_sort_by_date(tmp_path: Path, name: str) -> None:
    feature = tmp_path / "migrations"
    feature.mkdir()
    (feature / name).write_text("SELECT 1;")

    with pytest.raises(ValueError, match="Invalid migration filename"):
        Database(tmp_path / "test.db").migrate((*migration_directories(), feature))


def test_rejects_a_migration_name_used_in_two_folders(tmp_path: Path) -> None:
    folders = [tmp_path / "a", tmp_path / "b"]
    for folder in folders:
        folder.mkdir()
        (folder / "202612151200_same.sql").write_text("SELECT 1;")

    with pytest.raises(ValueError, match=r"used twice: 202612151200_same\.sql"):
        Database(tmp_path / "test.db").migrate(folders)


def test_foreign_keys_and_unique_constraints_enforced(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    db.migrate()

    with db.connect() as conn:
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                """
                INSERT INTO sessions (
                    id, node_id, project_id, snapshot_id, title, provider, agent, mode,
                    state, source_ref, branch_name, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    str(uuid4()),
                    str(uuid4()),
                    str(uuid4()),
                    str(uuid4()),
                    "Broken FK session",
                    "claude",
                    "coder",
                    "autonomous",
                    "queued",
                    "main",
                    f"nightdokk/{uuid4()}",
                    "2026-12-11T12:00:00+00:00",
                    "2026-12-11T12:00:00+00:00",
                ),
            )

        sha = "a" * 64
        conn.execute(
            """
            INSERT INTO config_snapshots (id, kind, sha256, payload_json, created_at)
            VALUES (?, 'session', ?, '{}', '2026-12-11T12:00:00+00:00');
            """,
            (str(uuid4()), sha),
        )
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                """
                INSERT INTO config_snapshots (id, kind, sha256, payload_json, created_at)
                VALUES (?, 'session', ?, '{}', '2026-12-11T12:00:00+00:00');
                """,
                (str(uuid4()), sha),
            )


def test_online_backup_produces_valid_copy_with_data(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    db.migrate()

    project_id = str(uuid4())
    with db.connect() as conn, conn:
        conn.execute(
            """
            INSERT INTO projects (
                id, name, repo_path, worktrees_root, default_branch, theme_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?);
            """,
            (
                project_id,
                "nightdokk",
                "/tmp/nightdokk",
                None,
                "main",
                "{}",
                "2026-12-11T12:00:00+00:00",
            ),
        )

    backup_path = tmp_path / "backup.db"
    db.backup_to(backup_path)

    assert backup_path.exists()
    backup_conn = sqlite3.connect(backup_path)
    backup_conn.row_factory = sqlite3.Row
    try:
        integrity = backup_conn.execute("PRAGMA integrity_check;").fetchone()[0]
        row = backup_conn.execute(
            "SELECT id, name FROM projects WHERE id = ?;", (project_id,)
        ).fetchone()
    finally:
        backup_conn.close()

    assert integrity == "ok"
    assert row is not None
    assert row["name"] == "nightdokk"


def test_a_failed_migration_leaves_neither_its_tables_nor_its_record(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    db.migrate(migration_directories()[:1])
    feature = tmp_path / "migrations"
    feature.mkdir()
    (feature / "202612151200_broken.sql").write_text(
        "CREATE TABLE half_done (id TEXT);\nINSERT INTO missing_table VALUES (1);"
    )

    with pytest.raises(sqlite3.OperationalError, match="missing_table"):
        db.migrate((*migration_directories()[:1], feature))

    with db.connect() as conn:
        tables = {str(row["name"]) for row in conn.execute("SELECT name FROM sqlite_master")}
        names = {str(row["name"]) for row in conn.execute("SELECT name FROM schema_migrations")}
    assert "half_done" not in tables
    assert "202612151200_broken.sql" not in names


def test_session_tags_move_to_the_run_that_owns_the_session(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")
    before = [p for p in migration_directories()[0].glob("*.sql") if p.name < "202612220210"]
    folder = tmp_path / "old"
    folder.mkdir()
    for path in before:
        (folder / path.name).write_text(path.read_text())
    db.migrate((folder,))
    single, step, run, project, node, snapshot = (str(uuid4()) for _ in range(6))
    with db.connect() as conn, conn:
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute(
            "INSERT INTO orchestrator_runs (id, project_id, node_id, snapshot_id, name, state,"
            " created_at, updated_at) VALUES (?, ?, ?, ?, 'r', 'running', 't', 't')",
            (run, project, node, snapshot),
        )
        conn.executemany(
            "INSERT INTO sessions (id, node_id, project_id, snapshot_id, orchestrator_run_id,"
            " title, provider, agent, mode, state, source_ref, branch_name, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, 's', 'codex', 'coder', 'auto', 'completed',"
            " 'main', 'b', 't', 't')",
            [(single, node, project, snapshot, None), (step, node, project, snapshot, run)],
        )
        conn.executemany(
            "INSERT INTO session_tags (session_id, tag) VALUES (?, ?)",
            [(single, "a"), (single, "b"), (step, "b"), (step, "c")],
        )

    db.migrate()

    with db.connect() as conn:
        rows = conn.execute("SELECT run_id, tag FROM run_tags ORDER BY run_id, tag").fetchall()
    assert {(str(r[0]), str(r[1])) for r in rows} == {
        (single, "a"),
        (single, "b"),
        (run, "b"),
        (run, "c"),
    }
