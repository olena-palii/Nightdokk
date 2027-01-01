import subprocess
from pathlib import Path

import pytest

from nightdokk.features.updates.models import kinds_of
from support import GIT

_REPOSITORY = Path(__file__).parents[2]
_START_SCRIPTS = ("scripts/run.mjs",)
_MIGRATIONS = "backend/src/nightdokk/adapters/sqlite/migrations"

EXAMPLES = {
    "frontend/src/App.tsx": "page",
    "frontend/index.html": "page",
    "frontend/package-lock.json": "packages",
    "backend/uv.lock": "packages",
    "backend/.python-version": "packages",
    f"{_MIGRATIONS}/001_initial.sql": "migration",
    "backend/src/nightdokk/features/issues/migrations/202612221336_issues.sql": "migration",
    "backend/src/nightdokk/bootstrap.py": "code",
    "scripts/updates/command.mjs": "code",
    "package.json": "code",
    "containers/Containerfile": "image",
    "containers/agy/hooks.json": "image",
    "server/src/database/migrations/001_start.sql": "code",
}
NEVER_RUN = [
    "README.md",
    "docs/architecture/package-lock.json",
    ".github/workflows/ci.yml",
    ".claude/skills/unslop/SKILL.md",
    "backend/tests/test_updates.py",
    "backend/models/update_try_model.py",
    "frontend/e2e/page-states.ts",
    "frontend/src/App.test.tsx",
    "frontend/src/test/setup.ts",
    "scripts/supervisor.test.mjs",
    "scripts/run.mjs",
]


def _tracked() -> list[str]:
    listed = subprocess.run(
        [GIT, "ls-files", "-z"], cwd=_REPOSITORY, check=True, capture_output=True
    )
    return listed.stdout.decode().split("\0")[:-1]


@pytest.mark.parametrize(("path", "kind"), EXAMPLES.items())
def test_each_file_of_nightdokk_has_the_kind_of_what_uses_it(path: str, kind: str) -> None:
    assert path in _tracked()
    assert kinds_of([path], _START_SCRIPTS, starts_again=False) == (kind,)


@pytest.mark.parametrize("path", NEVER_RUN)
def test_files_that_the_backend_never_runs_have_no_kind(path: str) -> None:
    assert path in _tracked()
    assert kinds_of([path], _START_SCRIPTS, starts_again=False) == ()


def test_a_file_that_no_rule_knows_is_code() -> None:
    assert kinds_of(["new/folder/file.xyz"], _START_SCRIPTS, starts_again=False) == ("code",)


def test_every_sql_file_that_changes_the_database_is_a_migration() -> None:
    scripts = [
        path
        for path in _tracked()
        if path.startswith("backend/") and path.endswith(".sql") and "schema.sql" not in path
    ]
    assert len(scripts) > 10
    assert {kinds_of([path], _START_SCRIPTS, starts_again=False) for path in scripts} == {
        ("migration",)
    }


def test_kinds_are_listed_once_and_in_one_order() -> None:
    assert kinds_of([*reversed(EXAMPLES)], _START_SCRIPTS, starts_again=True) == (
        "page",
        "code",
        "migration",
        "packages",
        "image",
        "start_scripts",
    )
