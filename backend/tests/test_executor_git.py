import os
import subprocess
from collections.abc import Callable
from pathlib import Path
from uuid import uuid4

import pytest

from executor_process import (
    ExecutorGoneError,
    ExecutorProcess,
    VcsThroughExecutor,
    running_executor,
    workspace_in,
)
from support import GIT

_GIT_CALLS = 30


def _git(cwd: Path, *args: str) -> str:
    identity = ["-c", "user.name=Test", "-c", "user.email=test@nightdokk.local"]
    done = subprocess.run(
        [GIT, *identity, *args], cwd=cwd, check=True, capture_output=True, text=True
    )
    return done.stdout.strip()


class KillingGit:
    def __init__(self, folder: Path) -> None:
        self._calls = folder / "calls"
        self._deadly = folder / "deadly"
        self.program = folder / "git"
        self.program.write_text(
            f"""#!/bin/sh
read -r calls < '{self._calls}'
calls=$((calls + 1))
echo "$calls" > '{self._calls}'
read -r deadly when < '{self._deadly}'
if [ "$calls" != "$deadly" ]; then exec '{GIT}' "$@"; fi
if [ "$when" = after ]; then '{GIT}' "$@" > /dev/null 2>&1; fi
kill -9 $PPID
""",
            encoding="utf-8",
        )
        self.program.chmod(0o755)
        self.kill_at(0, "before")

    def kill_at(self, call: int, when: str) -> None:
        self._calls.write_text("0\n", encoding="utf-8")
        self._deadly.write_text(f"{call} {when}\n", encoding="utf-8")


class Work:
    def __init__(self, folder: Path, executor: ExecutorProcess, git: KillingGit) -> None:
        self._executor = executor
        self._vcs = VcsThroughExecutor(executor)
        self._killing = git
        self.repo = folder / "repo"
        self.repo.mkdir()
        _git(self.repo, "init", "-q", "-b", "main")
        _git(self.repo, "commit", "-q", "--allow-empty", "-m", "initial")
        self._folder = folder
        self._at = ""

    def begin(self, name: str) -> None:
        self.clone = workspace_in(self._folder)
        self.branch = f"nightdokk/{name}"
        self._vcs.create_isolated_clone(self.repo, self.branch, self.clone)
        _git(self.clone, "commit", "-q", "--allow-empty", "-m", name)
        self.commit = _git(self.clone, "rev-parse", "HEAD")

    def kill_at(self, call: int, when: str) -> None:
        self._at = f"call {call}, {when}"
        self._killing.kill_at(call, when)

    def is_fetched(self) -> bool:
        listed = _git(self.repo, "for-each-ref", "--format=%(objectname)", "refs/heads")
        return self.commit in listed.split()

    def check(self) -> None:
        in_clone = self.clone.exists() and _git(self.clone, "rev-parse", "HEAD") == self.commit
        assert in_clone or self.is_fetched(), f"The commit is lost: {self._at}"
        assert _git(self.repo, "symbolic-ref", "HEAD") == "refs/heads/main"
        assert _git(self.repo, "status", "--porcelain") == ""

    def read(self) -> None:
        self._vcs.added_by_branch(self.repo, self.clone, self.branch)

    def fetch(self) -> None:
        self._vcs.fetch_branch(self.repo, self.clone, self.branch, self.commit)

    def remove(self) -> None:
        self._vcs.remove_workspace(self.clone)

    def is_killed_in(self, step: Callable[[], None]) -> bool:
        try:
            step()
        except ExecutorGoneError:
            self.check()
            step()
            self.check()
            return True
        return False


@pytest.mark.parametrize("when", ["before", "after"])
@pytest.mark.parametrize("name", ["read", "fetch", "remove"])
def test_an_executor_that_is_killed_at_any_call_of_git_loses_no_commit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, name: str, when: str
) -> None:
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    programs = tmp_path / "bin"
    programs.mkdir()
    git = KillingGit(programs)
    monkeypatch.setenv("PATH", str(programs), prepend=os.pathsep)
    with running_executor(tmp_path / "data") as executor:
        work = Work(tmp_path, executor, git)
        for call in range(1, _GIT_CALLS):
            work.kill_at(0, when)
            work.begin(uuid4().hex)
            if name == "remove":
                work.fetch()
            work.kill_at(call, when)
            was_killed = work.is_killed_in(getattr(work, name))
            work.kill_at(0, when)
            if name == "read":
                work.fetch()
            assert work.is_fetched()
            assert work.clone.exists() == (name != "remove")
            if not was_killed:
                assert call > 1
                return
    pytest.fail(f"The step calls Git more than {_GIT_CALLS} times")
