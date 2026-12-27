import os
import subprocess
import sys
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from fastapi import FastAPI, HTTPException

from nightdokk.adapters.sqlite.database import (
    Database,
    apply_migrations,
    migration_directories,
    migration_files,
)
from nightdokk.core.models import Session
from nightdokk.features.update_try import feature
from support import GIT, create_session

_TOOL = """#!/bin/sh
echo "{name} $*" >> {log}
{then}
"""
_SECONDS = 60


class Try:
    def __init__(self, folder: Path) -> None:
        self.folder = folder / "try"
        self.database = self.folder / "nightdokk.db"
        self.project = folder / "project"
        self._outside = folder
        self._log = folder / "tools.log"
        tools = folder / "tools"
        tools.mkdir()
        for name, then in (("podman", "exit 1"), ("git", f'exec {GIT} "$@"')):
            tool = tools / name
            tool.write_text(_TOOL.format(name=name, log=self._log, then=then))
            tool.chmod(0o755)
        (self.folder / "tmp").mkdir(parents=True)
        subprocess.run([GIT, "init", "--quiet", self.project], check=True)
        self._env = {
            "PATH": f"{tools}:{os.environ['PATH']}",
            "HOME": str(folder),
            "TMPDIR": str(self.folder / "tmp"),
            "NIGHTDOKK_PROJECT_DIR": str(self.project),
            "NIGHTDOKK_DB_PATH": str(self.database),
            "NIGHTDOKK_BACKUP_DIR": str(self.folder / "backups"),
            "NIGHTDOKK_SESSION_IMAGE": "none",
        }

    def run(self) -> tuple[int, str]:
        with subprocess.Popen(
            (sys.executable, "-m", "nightdokk", "update-try"),
            env=self._env,
            stdin=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        ) as process:
            assert process.stderr is not None
            said = process.stderr.read()
            return process.wait(_SECONDS), said

    def files_outside(self) -> dict[Path, int]:
        return {
            path: path.stat().st_mtime_ns
            for path in self._outside.rglob("*")
            if path.is_file() and path != self._log and self.folder not in path.parents
        }

    def called(self) -> str:
        return self._log.read_text()


def _migrations(database: Path) -> set[str]:
    with Database(database).connect() as conn:
        return {str(row[0]) for row in conn.execute("SELECT name FROM schema_migrations")}


def _saved_session(database: Database, folder: Path) -> Session:
    session = create_session(database, folder)
    with database.write() as conn:
        conn.execute("UPDATE nodes SET name = 'elsewhere'")
    return session


def test_the_whole_backend_starts_on_an_older_copy_and_touches_nothing_else(tmp_path: Path) -> None:
    trial = Try(tmp_path)
    copy = Database(trial.database)
    *older, newest = migration_files(migration_directories())
    with copy.connect() as conn:
        apply_migrations(conn, older)
    session = _saved_session(copy, tmp_path)
    copy.close()
    before = trial.files_outside()

    code, said = trial.run()

    assert code == 0, said
    assert newest.name in _migrations(trial.database)
    assert len(before) > 1
    assert trial.files_outside() == before
    calls = trial.called()
    assert "git " in calls
    assert "podman" not in calls
    assert "fetch" not in calls
    with Database(trial.database).connect() as conn:
        state = conn.execute("SELECT state FROM sessions WHERE id = ?", (str(session.id),))
        assert state.fetchone()[0] == session.state


def test_a_row_that_the_new_version_cannot_read_fails_the_try(tmp_path: Path) -> None:
    trial = Try(tmp_path)
    copy = Database(trial.database)
    copy.migrate()
    _saved_session(copy, tmp_path)
    with copy.write() as conn:
        conn.execute("UPDATE sessions SET created_at = 'yesterday'")
    copy.close()

    code, said = trial.run()

    assert code == 1
    assert "yesterday" in said


def _answering(app: FastAPI, status: int = 200) -> Callable[[], FastAPI]:
    @app.get("/{path:path}")
    def answer(path: str) -> str:
        if path == "api/runs" and status != 200:
            raise HTTPException(status)
        return path

    return lambda: app


def test_an_answer_that_is_not_ok_fails_the_try(capsys: pytest.CaptureFixture[str]) -> None:
    assert feature.run(_answering(FastAPI()), lambda _: None) == 0

    assert feature.run(_answering(FastAPI(), 503), lambda _: None) == 1
    assert "/api/runs with 503" in capsys.readouterr().err


def test_what_starts_with_the_app_does_not_start_in_a_try() -> None:
    started: list[FastAPI] = []

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        started.append(app)
        yield

    assert feature.run(_answering(FastAPI(lifespan=lifespan)), lambda _: None) == 0
    assert started == []


def test_a_try_ends_with_the_command_that_started_it() -> None:
    code = (
        "import time\n"
        "from nightdokk.adapters.lan import when_stdin_closes\n"
        "from nightdokk.features.update_try import feature\n"
        "feature.run(lambda: print('building', flush=True) or time.sleep(60), when_stdin_closes)"
    )
    with subprocess.Popen(
        (sys.executable, "-c", code), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as process:
        assert process.stdin is not None
        assert process.stdout is not None
        assert process.stdout.readline() == "building\n"
        process.stdin.close()
        assert process.wait(10) == 1
