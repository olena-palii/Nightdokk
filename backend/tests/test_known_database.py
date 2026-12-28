import fcntl
import os
import subprocess
import sys
from pathlib import Path

import pytest

from nightdokk.adapters.sqlite.database import (
    Database,
    applied_migrations,
    apply_migrations,
    lock_file,
    migration_directories,
    migration_files,
)


@pytest.fixture
def database(tmp_path: Path) -> Path:
    newer = tmp_path / "299901010000_newer.sql"
    newer.write_text("CREATE TABLE newer (id TEXT);")
    path = tmp_path / "nightdokk.db"
    database = Database(path)
    with database.connect() as conn:
        apply_migrations(conn, [*migration_files(migration_directories())[:-1], newer])
    database.close()
    return path


def _start(database: Path) -> subprocess.CompletedProcess[str]:
    tools = database.parent / "tools"
    tools.mkdir()
    for name in ("git", "podman"):
        (tools / name).write_text("#!/bin/sh\nexit 1\n")
        (tools / name).chmod(0o755)
    address = ("--host", "127.0.0.1", "--port", "0")
    return subprocess.run(
        (sys.executable, "-m", "nightdokk", *address, "--only-known-database"),
        env={
            "PATH": f"{tools}:{os.environ['PATH']}",
            "NIGHTDOKK_DB_PATH": str(database),
            "NIGHTDOKK_SESSION_IMAGE": "none",
        },
        check=False,
        capture_output=True,
        text=True,
        timeout=60,
    )


def _migrations(path: Path) -> set[str]:
    with Database(path).connect() as conn:
        return applied_migrations(conn)


def test_a_guarded_start_changes_nothing_in_a_database_that_it_does_not_know(
    database: Path,
) -> None:
    before = _migrations(database)

    started = _start(database)

    assert started.returncode == 1
    assert "does not know 299901010000_newer.sql" in started.stderr
    assert "Traceback" not in started.stderr
    assert _migrations(database) == before


def test_the_database_is_compared_only_while_no_other_backend_can_change_it(
    database: Path,
) -> None:
    with lock_file(database).open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        started = _start(database)

    assert started.returncode == 1
    assert "already using" in started.stderr
    assert "does not know" not in started.stderr
