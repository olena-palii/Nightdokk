import json
import os
import shutil
import signal
import sqlite3
import subprocess
from collections.abc import Generator
from contextlib import closing, contextmanager
from pathlib import Path
from queue import Queue
from threading import Thread
from typing import IO, Any
from uuid import NAMESPACE_URL, uuid4, uuid5

import pytest
from httpx2 import Client

from nightdokk.features.doctor.service import IMAGE_LABEL, image_label

IMAGE = os.environ.get("NIGHTDOKK_SMOKE_IMAGE", "")
PODMAN = shutil.which("podman")
NODE = shutil.which("node") or "node"
REPOSITORY = Path(__file__).parents[2]
BACKEND = Path("backend/src/nightdokk")
_MIGRATIONS = Path("adapters/sqlite/migrations")

pytestmark = [
    pytest.mark.podman,
    pytest.mark.skipif(PODMAN is None, reason="podman is not on PATH"),
    pytest.mark.skipif(not IMAGE, reason="set NIGHTDOKK_SMOKE_IMAGE to a built session image"),
]

_AGENT = """#!/bin/bash
echo '{"type":"system","subtype":"init","session_id":"one"}'
n=0
while [ ! -e /artifacts/finish ]; do
  n=$((n + 1))
  echo '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"step-'$n'"}]}}'
  echo $n > /artifacts/steps.new
  mv /artifacts/steps.new /artifacts/steps
  sleep 0.1
done
echo '{"type":"result","subtype":"success","is_error":false}'
"""
_PODMAN = """#!/bin/bash
exec {podman} "${{@//nightdokk-claude-state/{volume}}}"
"""


def _run(*command: str | Path, cwd: Path | None = None) -> str:
    done = subprocess.run(command, cwd=cwd, check=True, capture_output=True, text=True)
    return done.stdout.strip()


def _commit(repository: Path, message: str) -> str:
    author = ("-c", "user.name=Test", "-c", "user.email=test@example.com")
    options = (*author, "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null")
    _run("git", *options, "commit", "--all", "--quiet", "--message", message, cwd=repository)
    return _run("git", "rev-parse", "HEAD", cwd=repository)


class Dock:
    def __init__(self, folder: Path, image: str, volume: str) -> None:
        self.image = image
        self.remote = folder / "remote"
        self.project = folder / "project"
        _run("git", "clone", "--quiet", "--no-hardlinks", REPOSITORY, self.remote)
        _run("git", "checkout", "--quiet", "-B", "main", cwd=self.remote)
        _run("git", "clone", "--quiet", self.remote, self.project)
        self._lines = Queue[str]()
        tools = folder / "tools"
        tools.mkdir()
        podman = tools / "podman"
        podman.write_text(_PODMAN.format(podman=PODMAN, volume=volume))
        podman.chmod(0o755)
        own = {name: value for name, value in os.environ.items() if "NIGHTDOKK" not in name}
        self._env = {
            **own,
            "PATH": f"{tools}:{own['PATH']}",
            "BROWSER": "none",
            "NIGHTDOKK_PROJECT_DIR": str(self.project),
            "NIGHTDOKK_SESSION_IMAGE": image,
        }
        database = self.project / "data" / "nightdokk.db"
        self._label = f"label=nightdokk.instance_id={uuid5(NAMESPACE_URL, database.as_uri())}"

    def remove_what_is_left(self) -> None:
        for kind, *options in (("container", "--all"), ("network",)):
            left = _run("podman", kind, "ls", *options, "--quiet", "--filter", self._label)
            if left:
                _run("podman", kind, "rm", "--force", *left.split())
        shutil.rmtree(self.project / "data", ignore_errors=True)

    def checkout(self) -> str:
        head = _run("git", "rev-parse", "HEAD", cwd=self.project)
        return head + _run("git", "status", "--porcelain", "--branch", cwd=self.project)

    @contextmanager
    def running(self) -> Generator[None]:
        command = (NODE, "scripts/run.mjs", "start")
        with subprocess.Popen(
            command, cwd=REPOSITORY, env=self._env, stdout=subprocess.PIPE, text=True
        ) as process:
            assert process.stdout is not None
            try:
                Thread(target=self._read, args=(process.stdout,), daemon=True).start()
                address = self.says("is open at").split()[-1]
                with Client(base_url=address, timeout=30) as self.api:
                    yield
            finally:
                process.send_signal(signal.SIGINT)

    def _read(self, output: IO[str]) -> None:
        for line in output:
            self._lines.put(line)

    def says(self, words: str) -> str:
        while words not in (line := self._lines.get(timeout=60)):
            pass
        return line

    def start_of_the_backend(self) -> str:
        return self.api.get("/api/health").headers["x-nightdokk-start"]

    def status(self) -> Any:
        return json.loads(self.update("--status").stdout)

    def update(self, *options: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            (NODE, "scripts/run.mjs", "update", *options),
            cwd=REPOSITORY,
            env=self._env,
            check=False,
            capture_output=True,
            text=True,
        )


class RunningAgent:
    def __init__(self, dock: Dock) -> None:
        self._dock = dock
        request = {
            "project_id": dock.api.get("/api/projects").json()[0]["id"],
            "title": "Count",
            "provider": "claude",
            "agent": "counter",
            "prompt": "Count",
        }
        created = dock.api.post("/api/sessions", json=request)
        assert created.status_code == 201, created.text
        self.id = created.json()["id"]
        self.steps: list[str] = []
        self._last_event = 0
        self._artifacts = dock.project / "data" / "artifacts" / self.id

    def container(self) -> str:
        label = f"label=nightdokk.session_id={self.id}"
        return _run("podman", "ps", "--no-trunc", "--quiet", "--filter", label)

    def _written(self) -> int:
        count = self._artifacts / "steps"
        return int(count.read_text()) if count.exists() else 0

    def follow_what_it_writes_from_now(self) -> None:
        wanted = self._written() + 5
        self._follow(wanted)
        assert len(self.steps) == wanted

    def _follow(self, wanted: int | None = None) -> None:
        url = f"/api/sessions/{self.id}/events/stream"
        headers = {"Last-Event-ID": str(self._last_event)}
        with self._dock.api.stream("GET", url, headers=headers) as answer:
            for line in answer.iter_lines():
                if not line.startswith("data: "):
                    continue
                event = json.loads(line.removeprefix("data: "))
                self._last_event = event["id"]
                if event["kind"] == "tool_call":
                    self.steps.append(json.loads(event["payload_json"])["name"])
                if wanted is not None and len(self.steps) >= wanted:
                    return

    def finish(self) -> list[str]:
        (self._artifacts / "finish").touch()
        self._follow()
        return [f"step-{number}" for number in range(1, self._written() + 1)]


@pytest.fixture
def dock(tmp_path: Path) -> Generator[Dock]:
    assert PODMAN is not None
    name = f"nightdokk-update-{uuid4()}"
    image = f"localhost/{name}"
    (tmp_path / "image").mkdir()
    (tmp_path / "image" / "claude").write_text(_AGENT)
    recipe = (
        f"FROM {IMAGE}\nCOPY --chmod=0755 claude /usr/local/bin/claude\n"
        f"LABEL {image_label(REPOSITORY)}\n"
    )
    (tmp_path / "image" / "Containerfile").write_text(recipe)
    first = _run(PODMAN, "build", "--quiet", "--tag", image, tmp_path / "image")
    try:
        dock = Dock(tmp_path, image, name)
        try:
            with dock.running():
                yield dock
        finally:
            dock.remove_what_is_left()
    finally:
        _run(PODMAN, "volume", "rm", "--force", name)
        _run(PODMAN, "image", "rm", "--force", "--ignore", image, first)


class Versions:
    def __init__(self, remote: Path) -> None:
        self._remote = remote
        self._bootstrap = remote / BACKEND / "bootstrap.py"
        self._good = self._bootstrap.read_text()

    def with_another_image(self, image: str) -> str:
        shutil.rmtree(self._remote / "containers")
        (self._remote / "containers").mkdir()
        recipe = f"FROM {image}\nRUN touch /tmp/newer\n"
        (self._remote / "containers" / "Containerfile").write_text(recipe)
        return self.good()

    def good(self) -> str:
        with (self._remote / "README.md").open("a") as readme:
            readme.write("A later version\n")
        return self._save(self._good)

    def with_new_code(self) -> str:
        return self._save(f"{self._good}\n_NEWER = True\n")

    def only_a_page(self) -> str:
        page = self._remote / "frontend" / "index.html"
        page.write_text(page.read_text().replace("<title>", "<title>Newer "))
        return self._save(self._good)

    def fails_on_a_copy(self) -> str:
        self._add_migration("299901010000_never.sql")
        return self._save(self._good.replace("    db.migrate()\n", "    db.migrate()\n    1 / 0\n"))

    def fails_only_for_real(self) -> str:
        (self._remote / BACKEND / _MIGRATIONS / "299901010000_never.sql").unlink()
        return self._save(self._with_a_start("os._exit(1)"))

    def migrates_and_fails_for_real(self) -> str:
        self._add_migration("299901010001_newer.sql")
        return self._save(self._with_a_start("os._exit(1)"))

    def _with_a_start(self, code: str) -> str:
        start = "        stopped, tried_to_recover = Event(), Event()\n"
        assert start in self._good
        return self._good.replace(start, f"        {code}\n{start}")

    def _add_migration(self, name: str) -> None:
        sql = f"CREATE TABLE {name[13:-4]} (id TEXT);"
        (self._remote / BACKEND / _MIGRATIONS / name).write_text(sql)

    def _save(self, bootstrap: str) -> str:
        self._bootstrap.write_text(bootstrap)
        _run("git", "add", "--all", cwd=self._remote)
        return _commit(self._remote, "feat: another version")


def _migrations(dock: Dock) -> set[str]:
    database = dock.project / "data" / "nightdokk.db"
    with closing(sqlite3.connect(f"{database.as_uri()}?mode=ro", uri=True)) as conn:
        return {name for (name,) in conn.execute("SELECT name FROM schema_migrations")}


def test_an_agent_works_through_good_and_failed_updates(dock: Dock) -> None:
    before = dock.checkout()
    versions = Versions(dock.remote)
    agent = RunningAgent(dock)
    agent.follow_what_it_writes_from_now()
    container = agent.container()
    assert container

    good = versions.good()
    updated = dock.update()
    assert updated.returncode == 0, updated.stderr
    dock.says(f"Version {good[:7]} is running")
    assert dock.status()["current"]["commit"] == good
    agent.follow_what_it_writes_from_now()
    migrations = _migrations(dock)

    versions.fails_on_a_copy()
    failed = dock.update()
    assert failed.returncode == 1
    assert "does not work on a copy of the database" in failed.stderr
    assert "ZeroDivisionError" in failed.stderr
    assert not (dock.project / "data" / "nightdokk.db.versions" / "try").exists()
    assert _migrations(dock) == migrations
    agent.follow_what_it_writes_from_now()

    versions.fails_only_for_real()
    failed = dock.update()
    assert failed.returncode == 1
    assert "was installed but is not used" in failed.stderr
    dock.says("The version before the update is running again")
    assert dock.status()["current"]["commit"] == good
    agent.follow_what_it_writes_from_now()

    versions.migrates_and_fails_for_real()
    stuck = dock.update()
    assert stuck.returncode == 1
    assert "the version before it does not start either" in stuck.stderr
    assert dock.status()["update"]["phase"] == "trying"
    assert _migrations(dock) == migrations | {"299901010001_newer.sql"}

    corrected = versions.with_another_image(dock.image)
    dock.update()
    dock.says(f"Version {corrected[:7]} is running")
    assert dock.status()["update"]["phase"] == "done"
    agent.follow_what_it_writes_from_now()
    assert agent.container() == container
    label = f'{{{{index .Labels "{IMAGE_LABEL}"}}}}'
    built = _run("podman", "image", "inspect", "--format", label, dock.image)
    assert f"{IMAGE_LABEL}={built}" == image_label(dock.remote)

    written = agent.finish()
    assert agent.steps == written
    assert dock.api.get(f"/api/sessions/{agent.id}").json()["state"] == "completed"
    assert dock.checkout() == before


def test_an_update_of_only_the_page_keeps_the_backend_and_the_next_one_restarts_it(
    dock: Dock,
) -> None:
    versions = Versions(dock.remote)
    versions.good()
    assert dock.update().returncode == 0
    dock.says("is running")
    agent = RunningAgent(dock)
    agent.follow_what_it_writes_from_now()

    start = dock.start_of_the_backend()
    assert start
    page = versions.only_a_page()
    updated = dock.update()
    assert updated.returncode == 0, updated.stderr
    dock.says(f"The page of version {page[:7]} is shown")
    assert dock.start_of_the_backend() == start
    assert "<title>Newer " in dock.api.get("/").text
    assert dock.api.get("/api/updates").json()["commit"] == page
    agent.follow_what_it_writes_from_now()

    code = versions.with_new_code()
    assert dock.update().returncode == 0
    dock.says(f"Version {code[:7]} is running")
    assert dock.start_of_the_backend() != start
    assert dock.api.get("/api/updates").json()["commit"] == code
    agent.follow_what_it_writes_from_now()
    assert agent.finish() == agent.steps
