import os
import subprocess
import sys
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from dataclasses import replace
from pathlib import Path
from uuid import uuid4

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
    with copy.write() as conn:
        conn.execute("ALTER TABLE sessions ADD COLUMN archived_at TEXT")
    session = _saved_session(copy, tmp_path)
    with copy.write() as conn:
        conn.execute("ALTER TABLE sessions DROP COLUMN archived_at")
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
    assert "The new version failed on /api/sessions with" in said
    assert "row_to_session" in said
    assert "yesterday" not in said


_SAVED = "secret"


def _fails_with_data() -> FastAPI:
    raise ValueError(_SAVED)


def test_a_failed_migration_or_start_does_not_show_what_is_saved(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    works = _trial(FastAPI(), tmp_path)
    for trial, step in (
        (replace(works, migrate=_fails_with_data), "the migration"),
        (replace(works, build=_fails_with_data), "the start"),
    ):
        assert feature.run(trial, lambda _: None) == 1
        said = capsys.readouterr().err
        assert f"The new version failed on {step} with ValueError" in said
        assert "_fails_with_data" in said
        assert _SAVED not in said


def _saved_run(database: Database, session: Session) -> None:
    with database.write() as conn:
        conn.execute(
            """
            INSERT INTO orchestrator_runs (id, project_id, node_id, snapshot_id, name, state,
                created_at, updated_at)
            VALUES (?, ?, ?, ?, 'Plan', 'completed', ?, ?)
            """,
            (
                str(uuid4()),
                str(session.project_id),
                str(session.node_id),
                str(session.snapshot_id),
                session.created_at.isoformat(),
                session.created_at.isoformat(),
            ),
        )


@pytest.mark.parametrize(
    ("broken", "page"),
    [
        (None, None),
        (
            "INSERT INTO events (session_id, kind, payload_json, created_at) "
            "SELECT id, 'secret', '{}', created_at FROM sessions",
            "/api/sessions/{}/events/stream",
        ),
        (
            "INSERT INTO artifacts SELECT 'secret', id, 'agent_output', 'log', 'text/plain', 1, "
            "created_at "
            "FROM sessions",
            "/api/sessions/{}/artifacts",
        ),
        (
            "INSERT INTO issues (id, run_id, source, title, details, priority, created_at) "
            "SELECT 'secret', id, 'user', '', '', 'P1', created_at FROM orchestrator_runs",
            "/api/runs/{}/issues",
        ),
    ],
)
def test_the_newest_sessions_and_runs_are_opened(
    tmp_path: Path, broken: str | None, page: str | None
) -> None:
    trial = Try(tmp_path)
    copy = Database(trial.database)
    copy.migrate()
    session = _saved_session(copy, tmp_path)
    _saved_run(copy, session)
    with copy.write() as conn:
        conn.execute("UPDATE sessions SET state = 'completed'")
        if broken is not None:
            conn.execute(broken)
    copy.close()

    code, said = trial.run()

    if page is None:
        assert code == 0, said
    else:
        assert code == 1
        assert f"The new version failed on {page} with" in said
        assert "secret" not in said


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ("DELETE FROM sessions", "sessions had 1 rows before the migration and has 0 after"),
        ("DROP TABLE issues", "issues had 0 rows before the migration and has no table after"),
        ("UPDATE projects SET name = 'other'", None),
    ],
)
def test_a_migration_that_loses_rows_fails_the_try(
    tmp_path: Path, change: str, message: str | None, capsys: pytest.CaptureFixture[str]
) -> None:
    copy = Database(tmp_path / "copy.db")
    copy.migrate()
    create_session(copy, tmp_path)

    def migrate() -> None:
        with copy.write() as conn:
            conn.execute("PRAGMA defer_foreign_keys = ON")
            conn.execute(change)

    code = feature.run(
        feature.Trial(tmp_path / "copy.db", migrate, _answering(FastAPI())), lambda _: None
    )

    assert code == (0 if message is None else 1)
    assert (message or "") in capsys.readouterr().err


def _trial(app: FastAPI, folder: Path, status: int = 200) -> feature.Trial:
    return feature.Trial(folder / "none.db", lambda: None, _answering(app, status))


def _answering(app: FastAPI, status: int = 200) -> Callable[[], FastAPI]:
    @app.get("/{path:path}")
    def answer(path: str) -> list[str]:
        if path == "api/limits" and status != 200:
            raise HTTPException(status)
        return []

    return lambda: app


def test_an_answer_that_is_not_ok_fails_the_try(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert feature.run(_trial(FastAPI(), tmp_path), lambda _: None) == 0

    assert feature.run(_trial(FastAPI(), tmp_path, 503), lambda _: None) == 1
    assert "/api/limits with 503" in capsys.readouterr().err


@pytest.mark.parametrize(("page", "detail"), [("sessions", "usage"), ("runs", "issues")])
def test_the_newest_are_chosen_by_time_also_at_a_whole_second(
    tmp_path: Path, page: str, detail: str
) -> None:
    app = FastAPI()
    opened: list[str] = []

    @app.get(f"/api/{page}")
    def items() -> list[dict[str, str]]:
        return [
            {"id": seconds, "created_at": f"2026-01-02T12:00:{seconds}Z", "state": "running"}
            for seconds in ("00", "00.250000", "00.500000", "01")
        ]

    @app.get(f"/api/{page}/{{item}}/{detail}")
    def details(item: str) -> list[str]:
        opened.append(item)
        return []

    assert feature.run(_trial(app, tmp_path), lambda _: None) == 0
    assert opened == ["01", "00.500000", "00.250000"]


def test_what_starts_with_the_app_does_not_start_in_a_try(tmp_path: Path) -> None:
    started: list[FastAPI] = []

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        started.append(app)
        yield

    assert feature.run(_trial(FastAPI(lifespan=lifespan), tmp_path), lambda _: None) == 0
    assert started == []


def test_a_try_ends_with_the_command_that_started_it() -> None:
    code = (
        "import time\n"
        "from nightdokk.adapters.lan import when_stdin_closes\n"
        "from nightdokk.features.update_try import feature\n"
        "from pathlib import Path\n"
        "build = lambda: print('building', flush=True) or time.sleep(60)\n"
        "feature.run(feature.Trial(Path('none.db'), lambda: None, build), when_stdin_closes)"
    )
    with subprocess.Popen(
        (sys.executable, "-c", code), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as process:
        assert process.stdin is not None
        assert process.stdout is not None
        assert process.stdout.readline() == "building\n"
        process.stdin.close()
        assert process.wait(10) == 1
