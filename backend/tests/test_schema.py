import difflib
from collections.abc import Sequence
from pathlib import Path

import pytest

from nightdokk.adapters.sqlite.database import migration_directories
from nightdokk.adapters.sqlite.schema import SCHEMA_FILE, dump_schema

REGENERATE_COMMAND = "npm run schema"


def schema_difference(directories: Sequence[Path] | None = None) -> str:
    committed = SCHEMA_FILE.read_text(encoding="utf-8")
    current = dump_schema(directories)
    if current == committed:
        return ""
    diff = difflib.unified_diff(
        committed.splitlines(keepends=True),
        current.splitlines(keepends=True),
        fromfile="committed schema.sql",
        tofile="schema from the migrations",
    )
    return (
        f"The migrations and {SCHEMA_FILE.name} disagree. "
        f"Run `{REGENERATE_COMMAND}` and commit the result.\n{''.join(diff)}"
    )


def plant(folder: Path, sql: str) -> tuple[Path, ...]:
    (folder / "999912312359_planted.sql").write_text(sql)
    return (*migration_directories(), folder)


def test_the_committed_schema_matches_the_migrations() -> None:
    difference = schema_difference()

    assert not difference, difference


@pytest.mark.parametrize(
    ("sql", "expected_line"),
    [
        (
            "ALTER TABLE sessions ADD COLUMN planted TEXT;",
            "+    planted TEXT",
        ),
        (
            "CREATE INDEX planted ON sessions (state);",
            "+CREATE INDEX planted ON sessions (state);",
        ),
        (
            "CREATE TRIGGER planted AFTER DELETE ON sessions BEGIN DELETE FROM events; END;",
            "+CREATE TRIGGER planted AFTER DELETE ON sessions BEGIN DELETE FROM events;",
        ),
    ],
)
def test_a_planted_change_fails_with_a_diff_and_the_command(
    tmp_path: Path, sql: str, expected_line: str
) -> None:
    difference = schema_difference(plant(tmp_path, sql))

    assert expected_line in difference.splitlines()
    assert "npm run schema" in difference


def test_comments_and_line_breaks_in_a_migration_do_not_change_the_dump(tmp_path: Path) -> None:
    plain, commented = tmp_path / "plain", tmp_path / "commented"
    plain.mkdir()
    commented.mkdir()

    expected = dump_schema(plant(plain, "CREATE TABLE notes (id TEXT, body TEXT DEFAULT ',(');"))
    actual = dump_schema(
        plant(
            commented,
            "CREATE TABLE notes (\n  id TEXT, -- the id\n  /* text */ body TEXT DEFAULT ',('\n);",
        )
    )

    assert actual == expected
