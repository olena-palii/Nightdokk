import os
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path
from uuid import uuid4

import pytest

from executor_process import ExecutorProcess, OtherFailureError, running_executor
from nightdokk.core.ports import NodeUnavailableError
from support import GIT


def _git(folder: Path, *args: str) -> str:
    identity = ["-c", "user.name=Test", "-c", "user.email=test@nightdokk.local"]
    done = subprocess.run(
        [GIT, *identity, *args], cwd=folder, check=True, capture_output=True, text=True
    )
    return done.stdout.strip()


def _program(folder: Path, name: str, text: str) -> Path:
    program = folder / name
    program.write_text(text, encoding="utf-8")
    program.chmod(0o755)
    return program


_SEARCH = """
import json, sys
from pathlib import Path

found = []
for file in sorted(Path(sys.argv[2]).rglob("text")):
    lines = file.read_text(encoding="utf-8").split("\\n")
    found.append({"RuleID": "proof", "StartLine": len(lines), "File": str(file)})
    for number, line in enumerate(lines, 1):
        if line.startswith("SECRET"):
            found.append({"RuleID": "found", "StartLine": number, "File": str(file)})
Path(sys.argv[sys.argv.index("--report-path") + 1]).write_text(json.dumps(found))
"""


class World:
    def __init__(self, folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        self.programs, self.temporary = folder / "bin", folder / "tmp"
        for each in (self.programs, self.temporary):
            each.mkdir()
        monkeypatch.setenv("PATH", str(self.programs), prepend=os.pathsep)
        monkeypatch.setenv("TMPDIR", str(self.temporary))
        self._folder = folder

    def with_search(self, text: str = _SEARCH) -> ExecutorProcess:
        search = _program(self.programs, "gitleaks", f"#!{sys.executable}\n{text}")
        _program(self.programs, "node", f"#!/bin/sh\necho '{search}'\n")
        return ExecutorProcess(self._folder / "data", "--gitleaks-installer", "gitleaks.mjs")


@pytest.fixture
def world(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> World:
    return World(tmp_path, monkeypatch)


@pytest.fixture
def executor(world: World) -> Iterator[ExecutorProcess]:
    running = world.with_search()
    while not running.ask("secrets.check")[0]["available"]:
        pass
    yield running
    running.end()


def _with_own_work(folder: Path, executor: ExecutorProcess) -> tuple[dict[str, object], str]:
    repo, project, session = folder / "repo", str(uuid4()), str(uuid4())
    repo.mkdir()
    _git(repo, "init", "-q", "-b", "main")
    _git(repo, "commit", "-q", "--allow-empty", "-m", "initial")
    executor.ask("project.set_folder", project=project, folder=str(repo), worktrees=None)
    work: dict[str, object] = {
        "project": {"id": project, "folder": "owner"},
        "workspace": {"kind": "session", "id": session},
        "branch": "nightdokk/one",
    }
    executor.ask("git.create_clone", **work, worktree=None)
    clone = executor.data / "sessions" / session / "workspace"
    for name in ("one", "two", "three"):
        (clone / name).write_text(f"SECRET {name}\n", encoding="utf-8")
        _git(clone, "add", ".")
        _git(clone, "commit", "-q", "-m", f"add {name}")
    return work, _git(clone, "rev-parse", "HEAD")


def test_the_secrets_of_a_branch_are_named_with_the_commit_that_was_searched(
    executor: ExecutorProcess, tmp_path: Path
) -> None:
    work, head = _with_own_work(tmp_path, executor)

    every, _ = executor.ask("secrets.find_in_branch", **work, limit=50)
    first, _ = executor.ask("secrets.find_in_branch", **work, limit=2)

    assert every["head"] == first["head"] == head
    assert {(each["rule"], each["where"].split(" ")[0]) for each in every["secrets"]} == {
        ("found", "one:1"),
        ("found", "two:1"),
        ("found", "three:1"),
    }
    assert first["secrets"] == every["secrets"][:2]


def _failure(executor: ExecutorProcess, method: str, **params: object) -> tuple[str, str]:
    with pytest.raises(OtherFailureError) as failed:
        executor.ask(method, **params)
    return failed.value.kind, str(failed.value)


def test_a_search_of_a_project_without_its_folder_waits_like_every_other_request(
    executor: ExecutorProcess,
) -> None:
    place = {"kind": "session", "id": str(uuid4())}
    project = {"id": str(uuid4()), "folder": "owner"}
    question = {"project": project, "workspace": place, "branch": "one", "limit": 1}

    with pytest.raises(NodeUnavailableError):
        executor.ask("secrets.find_in_branch", **question)


def test_without_its_program_the_search_says_that_it_is_not_ready(tmp_path: Path) -> None:
    with running_executor(tmp_path / "data") as executor:
        work, _ = _with_own_work(tmp_path, executor)
        refused = ("not_ready", "The search for secrets is not installed")

        assert executor.ask("secrets.check")[0] == {"available": False}
        assert _failure(executor, "secrets.find_in_branch", **work, limit=1) == refused
        assert _failure(executor, "secrets.find_in_texts", texts=[]) == refused


def test_a_search_that_broke_is_a_failure_and_not_a_clean_answer(world: World) -> None:
    executor = world.with_search("raise SystemExit(3)")
    while not executor.ask("secrets.check")[0]["available"]:
        pass

    kind, message = _failure(executor, "secrets.find_in_texts", texts=[])
    executor.end()

    assert (kind, "did not work" in message) == ("failed", True)
