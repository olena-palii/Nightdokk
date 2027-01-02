import json
import os
import select
import signal
import subprocess
import sys
from pathlib import Path
from threading import Event, Thread
from uuid import uuid4

import pytest

from nightdokk.executor.running_work import RunningWork
from support import GIT

_NODE, _PROJECT, _SESSION = (str(uuid4()) for _ in range(3))


class SlowGit:
    def __init__(self, folder: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        programs = folder / "bin"
        programs.mkdir()
        self.began, self._go = folder / "began", folder / "go"
        for pipe in (self.began, self._go):
            os.mkfifo(pipe)
        git = programs / "git"
        git.write_text(
            f"""#!/bin/sh
if [ "$1" = clone ]; then
  echo began > '{self.began}'
  read -r go < '{self._go}'
fi
exec '{GIT}' "$@"
""",
            encoding="utf-8",
        )
        git.chmod(0o755)
        monkeypatch.setenv("PATH", str(programs), prepend=os.pathsep)

    def wait_until_it_runs(self) -> None:
        assert self.began.read_text(encoding="utf-8") == "began\n"

    def let_go(self) -> None:
        self._go.write_text("go\n", encoding="utf-8")


class Started:
    def __init__(self, folder: Path, *options: str) -> None:
        self._asked = 0
        command = [sys.executable, "-m", "nightdokk.executor", "--node", _NODE]
        self.process = subprocess.Popen(
            [*command, "--data", str(folder / "data"), *options],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

    def says_something_within(self, seconds: float) -> bool:
        assert self.process.stdout is not None
        return bool(select.select([self.process.stdout], [], [], seconds)[0])

    def read(self) -> dict[str, object]:
        assert self.process.stdout is not None
        return json.loads(self.process.stdout.readline())

    def ask(self, method: str, **params: object) -> None:
        self._asked += 1
        self._send({"id": self._asked, "method": method, "params": params})

    def wait_for_search(self) -> None:
        while not self.is_search_ready():
            pass

    def is_search_ready(self) -> bool:
        self.ask("secrets.check")
        return self.read()["result"] == {"available": True}

    def cancel(self) -> None:
        self._send({"cancel": self._asked})

    def _send(self, message: dict[str, object]) -> None:
        assert self.process.stdin is not None
        self.process.stdin.write(f"{json.dumps(message)}\n".encode())
        self.process.stdin.flush()

    def close_its_input(self) -> None:
        assert self.process.stdin is not None
        self.process.stdin.close()
        self.process.stdin = None

    def wait_for_everything_it_started(self) -> None:
        self.process.communicate(timeout=60)


@pytest.fixture
def slow_git(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> SlowGit:
    repo = tmp_path / "repo"
    identity = ["-c", "user.name=Test", "-c", "user.email=test@nightdokk.local"]
    for arguments in (
        ["init", "-q", "-b", "main", str(repo)],
        ["-C", str(repo), *identity, "commit", "-q", "--allow-empty", "-m", "initial"],
    ):
        subprocess.run([GIT, *arguments], check=True)
    return SlowGit(tmp_path, monkeypatch)


def _cloning(folder: Path, git: SlowGit, *options: str) -> Started:
    executor = Started(folder, *options)
    executor.read()
    repo = str(folder / "repo")
    executor.ask("project.set_folder", project=_PROJECT, folder=repo, worktrees=None)
    executor.read()
    executor.ask(
        "git.create_clone",
        project={"id": _PROJECT, "folder": "owner"},
        worktree=None,
        branch="nightdokk/1",
        workspace={"kind": "session", "id": _SESSION},
    )
    git.wait_until_it_runs()
    return executor


def _workspace(folder: Path) -> Path:
    return folder / "data" / "sessions" / _SESSION / "workspace"


def test_an_executor_finishes_its_work_before_it_ends_and_before_the_next_one_begins(
    tmp_path: Path, slow_git: SlowGit
) -> None:
    old = _cloning(tmp_path, slow_git, "--finish-seconds", "60")
    old.close_its_input()
    new = Started(tmp_path)
    assert not new.says_something_within(2)
    assert old.process.poll() is None

    slow_git.let_go()

    assert "hello" in new.read()
    head = (_workspace(tmp_path) / ".git" / "HEAD").read_text(encoding="utf-8")
    assert head == "ref: refs/heads/nightdokk/1\n"
    for executor in (old, new):
        executor.wait_for_everything_it_started()
        assert executor.process.returncode == 0


def test_an_executor_that_waits_for_another_ends_with_its_server(
    tmp_path: Path, slow_git: SlowGit
) -> None:
    old = _cloning(tmp_path, slow_git)
    new = Started(tmp_path)
    assert not new.says_something_within(1)

    new.wait_for_everything_it_started()

    assert new.process.returncode == 0
    assert old.process.poll() is None
    slow_git.let_go()
    old.wait_for_everything_it_started()


def test_an_executor_ends_a_git_that_does_not_finish(tmp_path: Path, slow_git: SlowGit) -> None:
    executor = _cloning(tmp_path, slow_git, "--finish-seconds", "0")
    executor.wait_for_everything_it_started()
    assert executor.process.returncode == 0
    assert not _workspace(tmp_path).exists()


def test_work_is_still_waited_for_when_other_work_could_not_begin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    work, go, done = RunningWork(), Event(), Event()

    def job() -> None:
        go.wait()
        done.set()

    work.begin(job)
    with monkeypatch.context() as patch, pytest.raises(RuntimeError, match="no more threads"):

        def refuse(_thread: Thread) -> None:
            raise RuntimeError("no more threads")

        patch.setattr(Thread, "start", refuse)
        work.begin(job)
    go.set()
    work.end(60)
    assert done.is_set()


_OWNER = {"id": _PROJECT, "folder": "owner"}
_COMMIT, _OTHER_TIP = "a" * 40, "b" * 40
_ASKED: dict[str, tuple[str, dict[str, object]]] = {
    "gh": ("github.set_resolved", {"thread": "T1", "resolved": True}),
    "git": (
        "git.refresh_copy",
        {"project": _PROJECT, "url": "https://example.test/one.git", "base": "main"},
    ),
    "gitleaks": (
        "secrets.find_in_texts",
        {"texts": [{"where": "the message", "text": "private", "path": None}]},
    ),
    "git merge-base": (
        "git.push",
        {
            "project": _OWNER,
            "url": "https://example.test/one.git",
            "branch": "one",
            "commit": _COMMIT,
        },
    ),
    "git log": ("git.new_subjects", {"project": _OWNER, "commit": _COMMIT}),
    "git rev-list": ("git.has_work", {"project": _OWNER, "commit": _COMMIT, "base": "main"}),
}


class Hanging:
    def __init__(self, folder: Path, program: str, monkeypatch: pytest.MonkeyPatch) -> None:
        programs, self.temporary = folder / "bin", folder / "tmp"
        for each in (programs, self.temporary):
            each.mkdir()
        self._began, never = folder / "began", folder / "never"
        for pipe in (self._began, never):
            os.mkfifo(pipe)
        found = programs / "gitleaks"
        texts = {"node": f"#!/bin/sh\necho '{found}'\n", "gitleaks": "#!/bin/sh\n"}
        name, _, command = program.partition(" ")
        others = f"echo {_OTHER_TIP}; exit"
        only = f'case " $* " in *" {command} "*) ;; *) {others};; esac\n' if command else ""
        hang = f"echo $$ > '{self._began}'\nread -r line < '{never}'\n"
        texts[name] = f"#!/bin/sh\n{only}{hang}"
        for name, text in texts.items():
            (programs / name).write_text(text, encoding="utf-8")
            (programs / name).chmod(0o755)
        monkeypatch.setenv("PATH", str(programs), prepend=os.pathsep)
        monkeypatch.setenv("TMPDIR", str(self.temporary))
        self.executor = Started(
            folder, "--finish-seconds", "600", "--gitleaks-installer", "gitleaks.mjs"
        )
        self.executor.read()

    def begin(self, program: str) -> None:
        self.executor.wait_for_search()
        folder = str(self.temporary.parent)
        self.executor.ask("project.set_folder", project=_PROJECT, folder=folder, worktrees=None)
        self.executor.read()
        method, params = _ASKED[program]
        self.executor.ask(method, **params)

    def process_id(self) -> int:
        return int(self._began.read_text(encoding="utf-8"))


def _is_running(process: int) -> bool:
    try:
        os.kill(process, 0)
    except ProcessLookupError:
        return False
    return True


@pytest.mark.parametrize("program", [*_ASKED, "node"])
def test_a_program_that_hangs_ends_with_the_executor_and_leaves_no_text_behind(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, program: str
) -> None:
    hanging = Hanging(tmp_path, program, monkeypatch)
    if program != "node":
        hanging.begin(program)
    process = hanging.process_id()
    assert _is_running(process)
    searches = tmp_path / "data" / "searches"
    assert any(searches.iterdir()) == (program == "gitleaks")

    hanging.executor.close_its_input()
    hanging.executor.wait_for_everything_it_started()

    assert not _is_running(process)
    assert list(searches.iterdir()) == []
    assert list(hanging.temporary.iterdir()) == []


def test_the_next_executor_deletes_the_texts_of_a_search_that_was_cut_off(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    hanging = Hanging(tmp_path, "gitleaks", monkeypatch)
    hanging.begin("gitleaks")
    search = hanging.process_id()
    hanging.executor.process.kill()
    hanging.executor.process.wait()
    os.kill(search, signal.SIGKILL)
    searches = tmp_path / "data" / "searches"
    assert any(searches.iterdir())
    (searches / "mine").mkdir()
    (searches / "nightdokk-secrets-stuck").touch()

    following = Started(tmp_path)
    following.read()

    assert {entry.name for entry in searches.iterdir()} == {"mine", "nightdokk-secrets-stuck"}
    following.close_its_input()
    following.wait_for_everything_it_started()


@pytest.mark.parametrize(
    ("program", "failure"),
    [
        ("gh", ("remote", "unreachable")),
        ("git", ("remote", "unreachable")),
        ("gitleaks", ("failed", None)),
        ("git merge-base", ("remote", "unreachable")),
        ("git log", ("vcs", None)),
        ("git rev-list", ("vcs", None)),
    ],
)
def test_a_cancel_ends_a_program_that_hangs_and_is_never_a_success(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, program: str, failure: tuple[str, str | None]
) -> None:
    hanging = Hanging(tmp_path, program, monkeypatch)
    hanging.begin(program)
    process = hanging.process_id()

    hanging.executor.cancel()
    error = hanging.executor.read()["error"]

    assert not _is_running(process)
    assert isinstance(error, dict)
    assert (error["kind"], error["problem"]) == failure
    hanging.executor.close_its_input()
    hanging.executor.wait_for_everything_it_started()


def test_a_log_whose_reading_was_cancelled_is_never_taken_for_the_whole_log(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    log = tmp_path / "log"
    log.write_text("a line of the log\n" * 200_000, encoding="utf-8")
    gh = tmp_path / "gh"
    gh.write_text(f"#!/bin/sh\nexec cat '{log}'\n", encoding="utf-8")
    gh.chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path), prepend=os.pathsep)
    executor = Started(tmp_path)
    executor.read()
    repository = {"owner": "someone", "name": "project"}
    executor.ask("github.read_check_log", repository=repository, url="https://example.test/job/1")
    assert "line" in executor.read()

    executor.cancel()
    while "line" in (said := executor.read()):
        pass

    assert said["error"] == {
        "kind": "remote",
        "message": "Nightdokk is stopping",
        "problem": "unreachable",
    }
    executor.close_its_input()
    executor.wait_for_everything_it_started()


@pytest.mark.parametrize(
    ("method", "more"), [("git.added_by_branch", {}), ("secrets.find_in_branch", {"limit": 1})]
)
def test_a_cancel_ends_the_reading_of_a_branch_before_its_next_commit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, method: str, more: dict[str, object]
) -> None:
    repo, workspace = tmp_path / "repo", _workspace(tmp_path)
    programs, temporary = tmp_path / "bin", tmp_path / "tmp"
    began, go, read = (tmp_path / name for name in ("began", "go", "read"))
    for each in (programs, temporary):
        each.mkdir()
    for pipe in (began, go):
        os.mkfifo(pipe)
    identity = ["-c", "user.name=Test", "-c", "user.email=test@nightdokk.local"]
    commit = [*identity, "commit", "-q", "--allow-empty", "-m", "one"]
    for arguments in (
        ["init", "-q", "-b", "main", str(repo)],
        ["-C", str(repo), *commit],
        ["clone", "-q", str(repo), str(workspace)],
        ["-C", str(workspace), "checkout", "-q", "-b", "one"],
        *[["-C", str(workspace), *commit]] * 3,
    ):
        subprocess.run([GIT, *arguments], check=True)
    texts = {
        "git": f"""case " $* " in *" cat-file "*)
  echo read >> '{read}'
  if [ "$(wc -l < '{read}')" -eq 1 ]; then echo began > '{began}'; read -r go < '{go}'; fi
esac
exec '{GIT}' "$@"
""",
        "gitleaks": "exit 1\n",
        "node": f"echo '{programs / 'gitleaks'}'\n",
    }
    for name, text in texts.items():
        (programs / name).write_text(f"#!/bin/sh\n{text}", encoding="utf-8")
        (programs / name).chmod(0o755)
    monkeypatch.setenv("PATH", str(programs), prepend=os.pathsep)
    monkeypatch.setenv("TMPDIR", str(temporary))
    executor = Started(tmp_path, "--gitleaks-installer", "gitleaks.mjs")
    executor.read()
    executor.ask("project.set_folder", project=_PROJECT, folder=str(repo), worktrees=None)
    executor.read()
    executor.wait_for_search()
    place = {"kind": "session", "id": _SESSION}
    executor.ask(method, project=_OWNER, workspace=place, branch="one", **more)
    assert began.read_text(encoding="utf-8") == "began\n"

    executor.cancel()
    assert executor.is_search_ready()
    go.write_text("go\n", encoding="utf-8")
    error = executor.read()["error"]

    assert error == {
        "kind": "vcs",
        "message": "Reading what one adds was stopped",
        "problem": None,
    }
    assert read.read_text(encoding="utf-8") == "read\n"
    assert list(temporary.iterdir()) == []
    executor.close_its_input()
    executor.wait_for_everything_it_started()
