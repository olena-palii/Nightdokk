import os
import shutil
import sqlite3
import subprocess
import sys
from contextlib import closing
from datetime import timedelta
from functools import partial
from pathlib import Path
from threading import Event, Thread

import pytest

from demo.fakes import FakeClock
from nightdokk.adapters.code_repository import GitCodeRepository
from nightdokk.adapters.sqlite.update_state import UpdateState, installed_version
from nightdokk.adapters.web_build import newer_pages_for_devices, pages_of
from nightdokk.features.updates.service import NpmStart, UpdateService
from support import GIT

SOURCE = Path(__file__).parents[1] / "src"


def _git(folder: Path, *args: str) -> str:
    author = ("-c", "user.name=Test", "-c", "user.email=test@example.com")
    options = (*author, "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null")
    done = subprocess.run(
        [GIT, *options, *args], cwd=folder, check=True, capture_output=True, text=True
    )
    return done.stdout.strip()


def _commit(folder: Path, name: str, text: str) -> str:
    (folder / name).parent.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(text, encoding="utf-8")
    _git(folder, "add", "--all")
    _git(folder, "commit", "--quiet", "--message", name)
    return _git(folder, "rev-parse", "HEAD")


class Npm:
    def __init__(self, folder: Path) -> None:
        self.file = folder / "state.db"
        self.code = folder / "installed"
        self.page = folder / "page"
        with closing(sqlite3.connect(self.file)) as conn, conn:
            conn.execute("CREATE TABLE state (id INTEGER PRIMARY KEY, json TEXT NOT NULL)")
        self.save(None)

    def save(self, commit: str | None, running: Path | None = None) -> None:
        page = "null" if commit is None else f'{{"commit":"{commit}","folder":"{self.page}"}}'
        self.write(f'{{"running":"{running or self.code}","page":{page},"update":null}}')

    def write(self, text: str) -> None:
        with closing(sqlite3.connect(self.file)) as conn, conn:
            conn.execute("INSERT OR REPLACE INTO state VALUES (1, ?)", (text,))


@pytest.fixture
def npm(tmp_path: Path) -> Npm:
    return Npm(tmp_path)


def test_the_page_is_newer_only_while_the_backend_that_it_was_made_for_runs(npm: Npm) -> None:
    state = UpdateState(npm.file, npm.code)
    assert state.page_version() is None

    npm.save("b" * 40)
    page = state.page_version()
    assert page is not None
    assert (page.commit, page.folder) == ("b" * 40, npm.page)

    assert newer_pages_for_devices(state.page_version) == npm.page / "frontend/dist"

    npm.save("c" * 40, running=npm.page)
    assert state.page_version() is None
    assert newer_pages_for_devices(state.page_version) is None


def test_devices_get_the_pages_that_an_installed_version_brought_without_a_build(npm: Npm) -> None:
    def build(folder: Path) -> str | None:
        (folder / "index.html").write_text("built anew", encoding="utf-8")
        return None

    environment = {"NIGHTDOKK_UPDATE_STATE": str(npm.file)}
    installed = installed_version(environment, npm.code)
    shown = npm.file.parent / "shown"
    shown.mkdir()
    assert pages_of(installed, shown, build) is None
    assert (shown / "index.html").read_text(encoding="utf-8") == "built anew"

    built = npm.code / "frontend" / "dist"
    (built / "assets").mkdir(parents=True)
    (built / "index.html").write_text("installed", encoding="utf-8")
    (built / "assets" / "app.js").write_text("code", encoding="utf-8")
    assert pages_of(installed, shown, build) is None
    assert (shown / "index.html").read_text(encoding="utf-8") == "installed"
    assert (shown / "assets" / "app.js").read_text(encoding="utf-8") == "code"

    checkout = installed_version(environment, npm.file.parent / "projects" / "nightdokk")
    assert (checkout, installed_version({}, npm.code)) == (None, None)
    assert pages_of(checkout, shown, build) is None
    assert (shown / "index.html").read_text(encoding="utf-8") == "built anew"
    assert pages_of(installed, built / "index.html", build) is not None


def test_a_state_that_cannot_be_read_does_not_change_the_version(npm: Npm) -> None:
    state = UpdateState(npm.file, npm.code)
    npm.save("b" * 40)
    before = state.page_version()
    assert before is not None

    npm.write("half")
    assert state.page_version() == before
    npm.file.unlink()
    assert state.page_version() == before


def test_a_slow_read_of_an_older_state_does_not_replace_a_newer_one(
    npm: Npm, monkeypatch: pytest.MonkeyPatch
) -> None:
    state = UpdateState(npm.file, npm.code)
    has_read, newer_was_read = Event(), Event()

    class SlowToClose(sqlite3.Connection):
        def close(self) -> None:
            super().close()
            if not has_read.is_set():
                has_read.set()
                newer_was_read.wait(0.5)

    def read_the_newer_one() -> None:
        state.page_version()
        newer_was_read.set()

    monkeypatch.setattr(sqlite3, "connect", partial(sqlite3.connect, factory=SlowToClose))
    slow, later = Thread(target=state.page_version), Thread(target=read_the_newer_one)
    slow.start()
    assert has_read.wait(20)
    npm.save("b" * 40)
    later.start()
    for thread in (slow, later):
        thread.join(20)
    npm.write("half")

    page = state.page_version()
    assert page is not None
    assert page.commit == "b" * 40


def test_only_an_installed_version_of_npm_start_has_a_newer_page(npm: Npm, tmp_path: Path) -> None:
    npm.save("b" * 40)
    environment = {"NIGHTDOKK_UPDATE_STATE": str(npm.file)}

    read = UpdateState.reader(environment, npm.code, tmp_path)
    assert read is not None
    assert read() is not None
    assert UpdateState.reader(environment, npm.code, npm.code) is None
    assert UpdateState.reader({}, npm.code, tmp_path) is None


def test_after_an_update_of_only_the_page_its_version_is_compared_with_main(
    tmp_path: Path, npm: Npm
) -> None:
    origin = tmp_path / "origin"
    origin.mkdir()
    _git(origin, "init", "--quiet", "-b", "main")
    first = _commit(origin, "backend/code.py", "one")
    _git(tmp_path, "clone", "--quiet", str(origin), str(npm.code))
    page = _commit(origin, "frontend/page.tsx", "one")
    clock = FakeClock()
    state = UpdateState(npm.file, npm.code)
    code = GitCodeRepository(Path(GIT), npm.code)
    service = UpdateService(code, clock, NpmStart({}, state.page_version))
    service.check_if_due()
    before = service.status()
    assert (before.commit, before.behind, before.keeps_running) == (first, 1, True)

    npm.save(page)
    shown = service.status()
    assert (shown.commit, shown.short_commit, shown.state) == (page, page[:7], "checking")
    service.check_if_due()
    after = service.status()
    assert (after.commit, after.state, after.keeps_running) == (page, "up_to_date", False)
    assert service.backend_commit == first

    _commit(origin, "backend/code.py", "two")
    _commit(origin, "frontend/page.tsx", "two")
    clock.offset += timedelta(minutes=30)
    service.check_if_due()
    later = service.status()
    assert (later.behind, later.brings, later.keeps_running) == (2, ("page", "code"), False)


def test_nothing_is_promised_where_every_update_restarts_nightdokk(tmp_path: Path) -> None:
    origin = tmp_path / "origin"
    origin.mkdir()
    _git(origin, "init", "--quiet", "-b", "main")
    _commit(origin, "frontend/page.tsx", "one")
    _git(tmp_path, "clone", "--quiet", str(origin), "checkout")
    _commit(origin, "frontend/page.tsx", "two")
    code = GitCodeRepository(Path(GIT), tmp_path / "checkout")
    service = UpdateService(code, FakeClock(), NpmStart({}))

    service.check_if_due()

    assert (service.status().brings, service.status().keeps_running) == (("page",), False)


def test_the_update_command_reads_the_kinds_between_two_commits(tmp_path: Path) -> None:
    folder = tmp_path / "version"
    shutil.copytree(SOURCE, folder / "backend" / "src")
    _git(folder, "init", "--quiet", "-b", "main")
    start = _commit(folder, ".gitignore", "__pycache__/\n")

    def kinds() -> str:
        done = subprocess.run(
            [sys.executable, "-m", "nightdokk", "update-kinds", start],
            cwd=folder / "backend",
            env={**os.environ, "PYTHONPATH": str(folder / "backend" / "src")},
            check=True,
            capture_output=True,
            text=True,
        )
        return done.stdout.strip()

    _commit(folder, "frontend/src/new.tsx", "page")
    _commit(folder, "docs/new.md", "text")
    assert kinds() == "page"
    _commit(folder, "scripts/supervisor.mjs", "changed")
    assert kinds() == "page code"


def test_older_scripts_of_npm_start_do_not_change_what_the_update_command_will_do(
    tmp_path: Path,
) -> None:
    script = "scripts/supervisor.mjs"
    origin = tmp_path / "origin"
    origin.mkdir()
    _git(origin, "init", "--quiet", "-b", "main")
    _commit(origin, script, "loaded")
    loaded = {script: _git(origin, "rev-parse", f"HEAD:{script}")}
    _commit(origin, script, "installed later")
    _git(tmp_path, "clone", "--quiet", str(origin), "installed")
    clock = FakeClock()
    code = GitCodeRepository(Path(GIT), tmp_path / "installed")
    service = UpdateService(code, clock, NpmStart(loaded, lambda: None))

    _commit(origin, "frontend/page.tsx", "one")
    service.check_if_due()
    only_page = service.status()
    assert (only_page.brings, only_page.keeps_running) == (("page", "start_scripts"), True)

    _commit(origin, script, "loaded")
    clock.offset += timedelta(minutes=30)
    service.check_if_due()
    restored = service.status()
    assert (restored.brings, restored.keeps_running) == (("page",), False)
