import errno
import os
import select
import signal
import subprocess
from pathlib import Path
from time import monotonic

import pytest

from nightdokk.adapters.code_repository import GitCodeRepository
from nightdokk.adapters.host import LocalHost
from nightdokk.core.ports import VcsError
from support import GIT


def _miss_the_children_once(monkeypatch: pytest.MonkeyPatch) -> list[bool]:
    kill_group = os.killpg
    leader_still_owns_its_id: list[bool] = []

    def kill(group: int, number: signal.Signals) -> None:
        found = subprocess.run(["/bin/ps", "-o", "pid=", "-p", str(group)], capture_output=True)
        leader_still_owns_its_id.append(bool(found.stdout.strip()))
        if len(leader_still_owns_its_id) == 1:
            os.kill(group, number)
        else:
            kill_group(group, number)

    monkeypatch.setattr(os, "killpg", kill)
    return leader_still_owns_its_id


def _script_with_a_child(tmp_path: Path) -> tuple[Path, Path]:
    started = tmp_path / "started"
    script = tmp_path / "slow"
    script.write_text(f"#!/bin/sh\nsleep 60 &\necho > '{started}'\nwait\n", encoding="utf-8")
    script.chmod(0o700)
    return script, started


def test_a_stop_ends_a_command_whose_child_missed_the_first_kill(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    script, started = _script_with_a_child(tmp_path)
    owned = _miss_the_children_once(monkeypatch)
    began = monotonic()

    done = LocalHost().run_until(started.exists, (str(script),))

    assert done.exit_code == 130
    assert owned == [True, True]
    assert monotonic() - began < 20


def test_a_stop_ends_a_command_when_its_end_cannot_be_watched(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def no_more_files() -> None:
        raise OSError(errno.EMFILE, "Too many open files")

    script, started = _script_with_a_child(tmp_path)
    monkeypatch.setattr(select, "kqueue", no_more_files, raising=False)
    began = monotonic()

    done = LocalHost().run_until(started.exists, (str(script),))

    assert done.exit_code == 130
    assert monotonic() - began < 20


def test_a_stopped_fetch_leaves_no_child_that_missed_the_first_kill(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repository = tmp_path / "repository"
    subprocess.run([GIT, "init", "-q", "-b", "main", repository], check=True)
    script, started = _script_with_a_child(tmp_path)
    alive = tmp_path / "alive"
    os.mkfifo(alive)
    reader = os.open(alive, os.O_RDONLY | os.O_NONBLOCK)
    script.write_text(
        f"#!/bin/sh\nexec 3>'{alive}'\nsleep 60 &\necho > '{started}'\nwait\n", encoding="utf-8"
    )
    for setting, value in (
        ("remote.origin.url", "ssh://example.invalid/repo"),
        ("core.sshCommand", str(script)),
        ("ssh.variant", "ssh"),
    ):
        subprocess.run([GIT, "-C", repository, "config", setting, value], check=True)
    _miss_the_children_once(monkeypatch)

    with pytest.raises(VcsError, match="was stopped"):
        GitCodeRepository(Path(GIT), repository).fetch_main(started.exists)

    began = monotonic()
    os.set_blocking(reader, True)
    assert os.read(reader, 100) == b""
    assert monotonic() - began < 20
    os.close(reader)
