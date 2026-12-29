import json
import os
import shutil
import signal
import subprocess
from collections.abc import Callable
from datetime import datetime
from functools import partial
from pathlib import Path
from typing import Any
from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import FakeClock
from nightdokk.adapters import update_command
from nightdokk.adapters.code_repository import GitCodeRepository
from nightdokk.adapters.podman import image_is_old
from nightdokk.adapters.update_command import NodeUpdateCommand
from nightdokk.core.ports import UpdateCommandError, VcsError
from nightdokk.features.connected_devices.service import DeviceRegistry
from nightdokk.features.device_gate.api import DeviceGate
from nightdokk.features.installation.api import build_installation_router
from nightdokk.features.installation.models import CommandStatus
from nightdokk.features.installation.service import (
    InstallationService,
    RunningVersion,
    UpdateCommand,
)
from nightdokk.features.updates.models import UpdateStatus
from support import GIT

OLD, NEW = "a" * 40, "b" * 40
INSTALL = "/api/updates/installation"
HERE = "http://localhost:5173"
HOST = "192.168.1.20:4321"
REPOSITORY = Path(__file__).parents[2]
BEHIND = UpdateStatus(
    state="behind",
    commit=OLD,
    short_commit=OLD[:7],
    has_local_changes=False,
    ahead=0,
    behind=1,
    missing=(),
    brings=(),
    keeps_running=False,
    checked_at=FakeClock().now(),
)


CODE_IN = partial(GitCodeRepository, Path(GIT))


class FakeCommand:
    def __init__(self) -> None:
        self.update: dict[str, Any] | None = None
        self.output: str | None = None
        self.starts = 0
        self.runs = True
        self.supervised = True
        self.start_again: bool | None = False
        self.refusal: str | None = None
        self.versions: dict[str, Any] = {}

    def status(self) -> str:
        answer = {
            "update": self.update,
            "commandRuns": self.runs,
            "supervised": self.supervised,
            "startAgain": self.start_again,
            **self.versions,
        }
        return self.output or json.dumps(answer)

    def start(self, running: str) -> str | None:
        assert running == OLD
        self.starts += 1
        if self.refusal is None:
            self.now("preparing", step="starting")
        return self.refusal

    def now(self, phase: str, **more: object) -> None:
        self.update = {"id": "one", "phase": phase, **more}


def _app(
    command: UpdateCommand | None, folder: Callable[[], str] | None = None, **version: object
) -> FastAPI:
    running = UpdateStatus.model_validate({**dict(BEHIND), **version})
    app = FastAPI()
    commit_of_folder = folder or (lambda: running.commit or "")
    read = RunningVersion(running.commit, commit_of_folder, lambda: running, lambda: False, False)
    installation = InstallationService(command, read, CODE_IN)
    app.include_router(build_installation_router(installation))
    return app


def _local(app: FastAPI) -> TestClient:
    return TestClient(app, base_url=HERE, client=("127.0.0.1", 1))


def _page(command: UpdateCommand | None, **version: object) -> TestClient:
    return _local(_app(command, None, **version))


def _shown(page: TestClient) -> dict[str, Any]:
    return page.get(INSTALL).json()


def test_an_update_shows_its_steps_and_is_not_started_again() -> None:
    command = FakeCommand()
    page = _page(command)
    assert _shown(page)["phase"] == "none"

    pressed = page.post(INSTALL)

    assert (pressed.status_code, pressed.json()["phase"]) == (202, "preparing")
    command.now("preparing", step="downloading")
    assert page.post(INSTALL).json()["step"] == "downloading"
    for phase in ("ready", "trying"):
        command.now(phase, to={"commit": NEW})
        shown = _page(command, commit=NEW if phase == "trying" else OLD).post(INSTALL).json()
        assert (shown["phase"], shown["short_commit"]) == ("switching", NEW[:7])
    assert command.starts == 1


@pytest.mark.parametrize(
    ("phase", "running", "goes_on", "shown"),
    [
        ("ready", OLD, {}, "switching"),
        ("ready", OLD, {"runs": False}, "stuck"),
        ("ready", OLD, {"supervised": False}, "stuck"),
        ("trying", NEW, {"runs": False}, "switching"),
        ("trying", NEW, {"supervised": False}, "stuck"),
        ("trying", OLD, {"runs": False}, "switching"),
        ("trying", OLD, {"supervised": False}, "stuck"),
    ],
)
def test_a_switch_that_nobody_continues_is_shown_as_stuck(
    phase: str, running: str, goes_on: dict[str, bool], shown: str
) -> None:
    command = FakeCommand()
    command.now(phase, to={"commit": NEW})
    command.runs = goes_on.get("runs", True)
    command.supervised = goes_on.get("supervised", True)

    installation = _shown(_page(command, commit=running))

    assert (installation["phase"], installation["running_commit"]) == (shown, running)
    assert ("npm start" in (installation["problem"] or "")) == (shown == "stuck")


@pytest.mark.parametrize(
    ("checkout", "build"),
    [(False, "npm run image:build"), (True, "npm run image:build -- --here")],
)
def test_the_page_names_the_command_for_an_old_image_until_it_is_built(
    checkout: bool, build: str
) -> None:
    is_old = Mock(side_effect=[True, False])
    app = FastAPI()
    running = RunningVersion(OLD, lambda: OLD, lambda: BEHIND, is_old, checkout)
    service = InstallationService(FakeCommand(), running, CODE_IN)
    app.include_router(build_installation_router(service))
    page = _local(app)

    assert [_shown(page)["image_command"] for _ in range(2)] == [build, None]


@pytest.mark.parametrize(("command", "folder"), [(None, OLD), (FakeCommand(), NEW)])
def test_a_page_that_asks_for_a_restart_does_not_ask_for_an_image_yet(
    command: FakeCommand | None, folder: str
) -> None:
    running = RunningVersion(OLD, lambda: folder, lambda: BEHIND, lambda: True, True)

    shown = InstallationService(command, running, CODE_IN).status()

    assert "run npm start" in (shown.blocked or "")
    assert shown.image_command is None


@pytest.mark.parametrize(
    ("exists", "inspect", "old"),
    [
        ("exit 0", "echo a=b; echo source=one", False),
        ("exit 0", "echo source=other", True),
        ("exit 1", "exit 125", True),
        ("exit 125", "exit 125", False),
        ("exit 0", "exit 125", False),
    ],
)
def test_an_image_is_old_only_when_podman_says_so(
    tmp_path: Path, exists: str, inspect: str, old: bool
) -> None:
    podman = tmp_path / "podman"
    podman.write_text(
        f'#!/bin/sh\n[ "$3" = "localhost/image" ] && {exists}\n'
        f'[ "$5" = "localhost/image" ] && {{ {inspect}; exit; }}\nexit 125\n',
        encoding="utf-8",
    )
    podman.chmod(0o755)

    assert image_is_old(podman, "localhost/image", "source=one") is old


def test_a_page_cannot_start_an_update_over_a_stuck_one() -> None:
    command = FakeCommand()
    command.now("trying", to={"commit": NEW})
    command.supervised = False
    page = _page(command)

    refused = page.post(INSTALL)

    assert (refused.status_code, command.starts) == (409, 0)
    assert refused.json()["detail"] == _shown(page)["blocked"] == "An update is not finished."
    assert "npm run update in a terminal" in _shown(page)["problem"]


def test_success_is_shown_only_by_the_new_version() -> None:
    command = FakeCommand()
    command.now("done", to={"commit": NEW})

    assert _shown(_page(command, commit=NEW))["phase"] == "done"
    assert _shown(_page(command, commit=NEW))["start_again"] is False
    for old_npm_start_or_needed in (None, True):
        command.start_again = old_npm_start_or_needed
        assert _shown(_page(command, commit=NEW))["start_again"] is True
    assert _shown(_page(command, commit=OLD))["phase"] == "none"


FINISHED = "2026-01-02T10:00:00Z"


@pytest.fixture
def updated(tmp_path: Path) -> FakeCommand:
    def git(*args: str) -> str:
        author = ("-c", "user.name=Test", "-c", "user.email=test@example.com")
        options = (*author, "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null")
        done = subprocess.run(
            [GIT, *options, *args], cwd=tmp_path, check=True, capture_output=True, text=True
        )
        return done.stdout.strip()

    git("init", "--quiet", "--initial-branch=main")
    commits: list[str] = []
    for title in ("before", "one", "two", "not installed yet"):
        git("commit", "--quiet", "--allow-empty", "--message", title)
        commits.append(git("rev-parse", "HEAD"))
    command = FakeCommand()
    command.versions = {
        "previous": {"commit": commits[0], "folder": "/gone"},
        "current": {"commit": commits[2], "folder": str(tmp_path)},
    }
    command.now("done", to={"commit": commits[2]}, finishedAt=FINISHED)
    return command


def _last_update(command: FakeCommand) -> dict[str, Any]:
    return _shown(_page(command, commit=command.versions["current"]["commit"]))["last_update"]


def test_the_commits_of_the_last_update_stay_after_a_later_update_failed(
    updated: FakeCommand,
) -> None:
    just_updated = _last_update(updated)
    titles = [commit["title"] for commit in just_updated["commits"]]
    assert (titles, just_updated["count"]) == (["two", "one"], 2)
    assert datetime.fromisoformat(just_updated["finished_at"]) == datetime.fromisoformat(FINISHED)

    updated.versions["current"]["installedAt"] = FINISHED
    updated.now("failed", problem="no network", finishedAt="2026-01-05T10:00:00Z")
    assert _last_update(updated) == just_updated

    del updated.versions["current"]["installedAt"]
    assert _last_update(updated) == {**just_updated, "finished_at": None}


def test_the_commits_of_an_update_are_read_from_git_once(updated: FakeCommand) -> None:
    current = updated.versions["current"]["commit"]
    version = UpdateStatus.model_validate({**dict(BEHIND), "commit": current})
    running = RunningVersion(current, lambda: current, lambda: version, lambda: False, False)
    code_in = Mock(side_effect=CODE_IN)
    service = InstallationService(updated, running, code_in)

    first, second = service.status().last_update, service.status().last_update

    assert first is not None
    assert (first.count, second) == (2, first)
    code_in.assert_called_once()


@pytest.mark.parametrize("not_in_git", [OLD, None])
def test_the_time_of_an_update_is_shown_also_without_its_commits(
    updated: FakeCommand, not_in_git: str | None
) -> None:
    updated.versions["previous"]["commit"] = not_in_git
    last = _last_update(updated)
    assert (last["count"], last["commits"]) == (0, [])
    assert datetime.fromisoformat(last["finished_at"]) == datetime.fromisoformat(FINISHED)


def test_the_last_update_is_unknown_for_a_version_that_no_update_installed(
    updated: FakeCommand,
) -> None:
    other = _shown(_page(updated, commit=NEW))
    assert (other["last_update"], other["never_updated"]) == (None, False)
    assert _shown(_page(FakeCommand()))["never_updated"] is True
    lost = FakeCommand()
    lost.versions = {"previous": updated.versions["previous"], "current": None}
    assert _shown(_page(lost))["never_updated"] is False
    assert _shown(_page(None))["never_updated"] is False
    updated.versions["previous"] = None
    assert _last_update(updated) is None


def test_after_an_update_of_only_the_page_the_backend_still_answers_for_its_own_folder() -> None:
    command = FakeCommand()
    command.now("done", to={"commit": NEW})
    newer = UpdateStatus.model_validate({**dict(BEHIND), "commit": NEW, "short_commit": NEW[:7]})
    running = RunningVersion(OLD, lambda: OLD, lambda: newer, lambda: False, False)
    service = InstallationService(command, running, CODE_IN)

    shown = service.status()

    assert (shown.phase, shown.running_commit, shown.blocked) == ("done", NEW, None)
    assert service.start().phase == "preparing"


def test_a_page_that_is_shown_while_the_state_is_read_is_not_taken_for_no_update() -> None:
    command = FakeCommand()
    command.now("done", to={"commit": NEW})
    shown = [OLD]

    def finish() -> str:
        shown.append(NEW)
        return FakeCommand.status(command)

    slow = Mock(status=finish)
    version = Mock(
        side_effect=lambda: UpdateStatus.model_validate({**dict(BEHIND), "commit": shown[-1]})
    )
    running = RunningVersion(OLD, lambda: OLD, version, lambda: False, False)

    installation = InstallationService(slow, running, CODE_IN).status()

    assert (installation.phase, installation.running_commit) == ("done", NEW)


def test_an_update_with_nothing_to_install_says_so_only_for_the_running_version() -> None:
    command = FakeCommand()
    command.now("already_running", to={"commit": NEW})

    shown = _shown(_page(command, commit=NEW))
    assert (shown["phase"], shown["short_commit"]) == ("already_running", NEW[:7])
    assert _shown(_page(command, commit=OLD))["phase"] == "none"


@pytest.mark.parametrize(
    "result",
    [
        {"phase": "failed", "problem": "no network"},
        {"phase": "failed", "problem": "no network", "to": {"commit": NEW}},
    ],
)
def test_a_failed_update_shows_its_reason_and_can_be_tried_again(result: dict[str, Any]) -> None:
    command = FakeCommand()
    command.now(**result)
    page = _page(command)
    shown = _shown(page)
    assert (shown["phase"], shown["problem"], shown["run"]) == ("failed", "no network", "one")

    assert page.post(INSTALL).json()["phase"] == "preparing"


def test_an_update_under_way_is_shown_without_a_reason_not_to_start() -> None:
    command = FakeCommand()
    command.now("preparing", step="downloading")
    page = _page(command, checked_at=None, state="checking")

    assert _shown(page)["blocked"] is None
    assert page.post(INSTALL).status_code == 202


def test_a_press_that_loses_to_a_terminal_shows_the_update_of_the_terminal() -> None:
    class TerminalIsFaster(FakeCommand):
        def start(self, running: str) -> str:
            self.now("preparing", step="downloading")
            return "Another update is already running"

    assert _page(TerminalIsFaster()).post(INSTALL).json()["step"] == "downloading"


def test_an_update_that_did_not_begin_says_why() -> None:
    command = FakeCommand()
    command.refusal = "disk is full"

    refused = _page(command).post(INSTALL)

    assert (refused.status_code, refused.json()["detail"]) == (409, "disk is full")


@pytest.mark.parametrize(
    ("version", "reason"),
    [
        ({"commit": None, "state": "unknown_version"}, "cannot read which commit"),
        ({"checked_at": None, "state": "checking"}, "is comparing"),
        ({"checked_at": None, "state": "check_failed"}, "could not be compared"),
        ({"ahead": 1, "state": "diverged"}, "commits that main does not have"),
    ],
)
def test_a_version_that_cannot_be_updated_says_why(version: dict[str, Any], reason: str) -> None:
    command = FakeCommand()
    page = _page(command, **version)

    assert reason in _shown(page)["blocked"]
    refused = page.post(INSTALL)
    assert refused.status_code == 409
    assert reason in refused.json()["detail"]
    assert command.starts == 0


def test_a_folder_with_other_code_than_the_running_version_runs_nothing(tmp_path: Path) -> None:
    said = tmp_path / "arguments"
    head = Mock(return_value=NEW)
    page = _local(_app(_command(tmp_path, f'echo "$@" >> "{said}"'), head))

    refused = page.post(INSTALL)

    assert (refused.status_code, _shown(page)["running_commit"]) == (409, OLD)
    assert "run npm start" in refused.json()["detail"] == _shown(page)["blocked"]
    head.side_effect = VcsError("no git")
    assert (page.get(INSTALL).status_code, page.post(INSTALL).status_code) == (503, 503)
    assert not said.exists()


def test_nothing_runs_while_the_running_commit_is_unknown(tmp_path: Path) -> None:
    said = tmp_path / "arguments"
    page = _page(_command(tmp_path, f'echo "$@" >> "{said}"'), commit=None)

    assert "which commit" in _shown(page)["blocked"]
    assert page.post(INSTALL).status_code == 409
    assert not said.exists()


@pytest.mark.parametrize(
    ("commits", "answer", "starts"), [([OLD, NEW], 409, 0), ([OLD, OLD, NEW], 202, 1)]
)
def test_the_folder_is_compared_before_every_launch(
    commits: list[str], answer: int, starts: int
) -> None:
    command = FakeCommand()

    pressed = _local(_app(command, Mock(side_effect=commits))).post(INSTALL)

    assert (pressed.status_code, command.starts) == (answer, starts)
    assert "other code" in pressed.text


def test_a_version_that_was_the_newest_at_the_last_check_can_be_updated() -> None:
    command = FakeCommand()

    pressed = _page(command, behind=0, state="up_to_date").post(INSTALL)

    assert pressed.json()["phase"] == "preparing"
    assert command.starts == 1


def test_only_a_nightdokk_that_npm_start_runs_updates_itself() -> None:
    page = _page(None)

    assert "npm start" in _shown(page)["blocked"]
    assert page.post(INSTALL).status_code == 409


def test_a_state_that_cannot_be_read_starts_nothing() -> None:
    command = FakeCommand()
    command.output = "not JSON"
    page = _page(command)

    assert (page.get(INSTALL).status_code, page.post(INSTALL).status_code) == (503, 503)
    assert command.starts == 0


@pytest.mark.parametrize(
    "headers",
    [{"Origin": "http://example.com"}, {"Host": "example.com"}, {"Origin": "http://localhost:1"}],
)
def test_another_site_in_the_browser_cannot_start_an_update(headers: dict[str, str]) -> None:
    command = FakeCommand()
    page = _page(command)

    assert page.post(INSTALL, headers=headers).status_code == 403
    assert command.starts == 0

    assert page.post(INSTALL, headers={"Origin": HERE}).status_code == 202


def test_only_a_connected_device_of_the_network_starts_an_update() -> None:
    command = FakeCommand()
    gate = DeviceGate(_app(command), DeviceRegistry(FakeClock()), "device", "the site stops")
    device = TestClient(gate, base_url=f"http://{HOST}", client=("192.168.1.30", 1))
    own = {"Origin": f"http://{HOST}"}

    assert device.post(INSTALL, headers=own).status_code == 403
    assert command.starts == 0

    device.post(gate.new_link(), headers=own, follow_redirects=False)
    assert device.post(INSTALL, headers=own).status_code == 202
    assert command.starts == 1


def _command(folder: Path, script: str) -> NodeUpdateCommand:
    node = folder / "node"
    node.write_text(f"#!/bin/sh\n{script}\n", encoding="utf-8")
    node.chmod(0o755)
    return NodeUpdateCommand(folder, str(node))


def test_the_request_cannot_choose_what_is_installed(tmp_path: Path) -> None:
    said = tmp_path / "arguments"
    status = json.dumps(
        {"update": None, "commandRuns": False, "supervised": True, "startAgain": False}
    )
    script = f"""echo "$@" >> "{said}"; echo '{status}'"""
    chosen = {"to": NEW, "remote": "https://example.com/other.git"}

    pressed = _page(_command(tmp_path, script)).post(INSTALL, params=chosen, json=chosen)

    assert pressed.status_code == 202
    asked = "scripts/run.mjs update --here --status\n"
    assert said.read_text() == f"{asked}scripts/run.mjs update --here --running {OLD}\n{asked}"


def test_a_long_state_is_read_to_its_end(tmp_path: Path) -> None:
    script = tmp_path / "scripts" / "run.mjs"
    script.parent.mkdir()
    script.write_text("console.log('x'.repeat(1_000_000)); process.exit(0);", encoding="utf-8")

    assert len(NodeUpdateCommand(tmp_path).status().strip()) == 1_000_000


def test_the_update_runs_in_a_session_of_its_own(tmp_path: Path) -> None:
    pid = tmp_path / "pid"
    script = f'echo $$ > "{pid}"; echo started; exec sleep 60'

    assert _command(tmp_path, script).start(OLD) is None

    update = int(pid.read_text())
    try:
        assert os.getsid(update) == update != os.getsid(0)
    finally:
        os.killpg(update, signal.SIGKILL)


@pytest.mark.parametrize(
    ("script", "problem"),
    [("echo 'disk is full' >&2; exit 1", "disk is full"), ("exit 3", "did not begin")],
)
def test_a_command_that_ends_before_it_begins_gives_its_reason(
    tmp_path: Path, script: str, problem: str
) -> None:
    command = _command(tmp_path, script)

    assert problem in (command.start(OLD) or "")
    with pytest.raises(UpdateCommandError, match="cannot be read"):
        command.status()


@pytest.fixture
def started(monkeypatch: pytest.MonkeyPatch) -> list[subprocess.Popen[bytes]]:
    popen: type[subprocess.Popen[bytes]] = subprocess.Popen
    processes: list[subprocess.Popen[bytes]] = []

    def remember(command: tuple[str, ...], **options: Any) -> subprocess.Popen[bytes]:
        processes.append(popen(command, **options))
        return processes[-1]

    monkeypatch.setattr(subprocess, "Popen", remember)
    return processes


def test_a_silent_command_does_not_hold_the_request(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, started: list[subprocess.Popen[bytes]]
) -> None:
    monkeypatch.setattr(update_command, "_SECONDS", 0.2)

    with pytest.raises(UpdateCommandError, match="may still begin"):
        _command(tmp_path, "exec sleep 60").start(OLD)

    started[0].kill()
    assert started[0].wait() == -signal.SIGKILL


def test_without_node_the_reason_is_given(tmp_path: Path) -> None:
    command = NodeUpdateCommand(tmp_path, str(tmp_path / "node"))
    with pytest.raises(UpdateCommandError, match="No such file"):
        command.start(OLD)
    with pytest.raises(UpdateCommandError, match="No such file"):
        command.status()


def test_the_real_command_goes_on_after_nobody_reads_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, started: list[subprocess.Popen[bytes]]
) -> None:
    node = shutil.which("node")
    assert node is not None
    monkeypatch.setenv("NIGHTDOKK_PROJECT_DIR", str(tmp_path))
    monkeypatch.setenv("NIGHTDOKK_DB_PATH", str(tmp_path / "test.db"))
    command = NodeUpdateCommand(REPOSITORY, node)
    assert CommandStatus.model_validate_json(command.status()).update is None

    head = subprocess.check_output([GIT, "rev-parse", "HEAD"], cwd=REPOSITORY, text=True).strip()
    assert command.start(head) is None

    assert started[-1].wait(60) == 1
    update = CommandStatus.model_validate_json(command.status()).update
    assert update is not None
    assert update.phase == "failed"
    assert "git remote failed" in (update.problem or "")
