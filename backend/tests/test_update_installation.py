import errno
import json
import os
import shutil
import signal
import subprocess
from collections.abc import Callable
from contextlib import suppress
from datetime import timedelta
from functools import partial
from pathlib import Path
from threading import Barrier, BrokenBarrierError, Event, Lock, Thread
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import FakeClock
from nightdokk.adapters import update_command
from nightdokk.adapters.session_image import PodmanSessionImage
from nightdokk.adapters.update_command import NodeUpdateCommand
from nightdokk.core.ports import UpdateCommandError
from nightdokk.core.session_image import IMAGE_LABEL, image_source_hash
from nightdokk.features.connected_devices.service import DeviceRegistry
from nightdokk.features.device_gate.api import DeviceGate
from nightdokk.features.update_installation import service
from nightdokk.features.update_installation.api import build_updates_router
from nightdokk.features.update_installation.models import CommandStatus
from nightdokk.features.update_installation.service import InstallationService, UpdateRefusedError
from nightdokk.features.updates.models import MissingCommit, RunningVersion

OLD, NEW = "a" * 40, "b" * 40
INSTALL = "/api/updates/installation"
HERE = "http://localhost:5173"
HOST = "192.168.1.20:4321"
REPOSITORY = Path(__file__).parents[2]


class FakeCommand:
    def __init__(self) -> None:
        self.supervised = True
        self.can_install = True
        self.update: dict[str, Any] | None = None
        self.starts = 0
        self.after: str | None = None
        self.reads = 0
        self.problem: str | None = None
        self.output: str | None = None

    def status(self) -> str:
        self.reads += 1
        return self.output or json.dumps({"supervised": self.supervised, "update": self.update})

    def start(self, after: str | None) -> None:
        self.after = after
        if self.problem is not None:
            raise UpdateCommandError(self.problem)
        self.starts += 1
        self.now("preparing", step="starting")

    def now(self, phase: str, **more: object) -> None:
        self.update = {"id": f"update-{self.starts}", "phase": phase, **more}


class Page:
    def __init__(
        self,
        command: FakeCommand | None = None,
        *,
        commit: str | None = OLD,
        ahead: int = 0,
        behind: int = 1,
    ) -> None:
        self.command = command or FakeCommand()
        self.clock = FakeClock()
        self.image_is_outdated: bool | None = False
        missing = (MissingCommit(commit=NEW, short_commit=NEW[:7], title="Newer"),)
        self.version = RunningVersion(
            state="behind",
            commit=commit,
            short_commit=commit and commit[:7],
            has_local_changes=False,
            ahead=ahead,
            behind=behind,
            missing=missing if behind else (),
            checked_at=None,
        )
        self.app = FastAPI()
        service = InstallationService(self.command, self, self.clock, self)
        self.app.include_router(build_updates_router(service))
        self.client = TestClient(self.app, base_url=HERE, client=("127.0.0.1", 1))

    def status(self) -> RunningVersion:
        return self.version

    def is_outdated(self) -> bool | None:
        return self.image_is_outdated

    def later(self, seconds: float) -> dict[str, Any]:
        self.clock.offset += timedelta(seconds=seconds)
        return self.client.get("/api/updates").json()["installation"]


def test_a_press_starts_one_update_and_every_page_sees_its_steps() -> None:
    page = Page()
    assert page.later(0)["phase"] == "none"

    pressed = page.client.post(INSTALL)
    again = page.client.post(INSTALL)

    assert (pressed.status_code, again.status_code, page.command.starts) == (202, 202, 1)
    assert pressed.json()["commit"] == OLD
    assert pressed.json()["installation"]["step"] == "starting"
    page.command.now("preparing", step="downloading")
    assert page.later(1)["step"] == "downloading"
    for phase in ("ready", "claimed", "trying"):
        page.command.now(phase, to={"commit": NEW})
        shown = page.later(1)
        assert (shown["phase"], shown["short_commit"]) == ("switching", NEW[:7])
        assert page.client.post(INSTALL).status_code == 202
    assert page.command.starts == 1


class _ReadByTwoAtOnce(FakeCommand):
    def __init__(self) -> None:
        super().__init__()
        self._both_read = Barrier(2)

    def status(self) -> str:
        said = super().status()
        with suppress(BrokenBarrierError):
            self._both_read.wait(0.5)
        return said


def test_presses_at_the_same_moment_start_one_update() -> None:
    page = Page(_ReadByTwoAtOnce())
    threads = [Thread(target=page.client.post, args=(INSTALL,)) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(20)

    assert page.command.starts == 1


class _FailsWhile(FakeCommand):
    def __init__(self, moment: str) -> None:
        super().__init__()
        self.moment = moment
        self.other: Callable[[], None] | None = None

    def _reach(self, moment: str) -> None:
        if self.other is not None and moment == self.moment:
            other, self.other = self.other, None
            other()

    def start(self, after: str | None) -> None:
        super().start(after)
        self._reach("it starts")
        if self.moment == "it starts":
            self.now("failed", problem="no network")

    def status(self) -> str:
        said = super().status()
        if self.starts > 0:
            self._reach("its state is read")
            self.now("failed", problem="no network")
        return said


@pytest.fixture
def asked(monkeypatch: pytest.MonkeyPatch) -> Event:
    waits = Event()

    class NoticedLock:
        def __init__(self) -> None:
            self._lock = Lock()

        def __enter__(self) -> None:
            if self._lock.locked():
                waits.set()
            self._lock.acquire()

        def __exit__(self, *_: object) -> None:
            self._lock.release()

    monkeypatch.setattr(service, "Lock", NoticedLock)
    return waits


@pytest.mark.parametrize("moment", ["it starts", "its state is read"])
def test_a_press_during_a_start_gets_its_result_also_when_it_failed(
    asked: Event, moment: str
) -> None:
    command = _FailsWhile(moment)
    page = Page(command)
    waiting = Thread(target=page.client.post, args=(INSTALL,))

    def press_again() -> None:
        waiting.start()
        assert asked.wait(20)

    command.other = press_again
    assert page.client.post(INSTALL).status_code == 202
    waiting.join(20)
    assert command.starts == 1

    assert page.client.post(INSTALL).status_code == 202
    assert command.starts == 2


def test_a_failure_that_no_page_has_seen_is_shown_before_another_try() -> None:
    page = Page()
    page.client.post(INSTALL)
    page.command.now("failed", problem="no network")
    shown = page.client.post(INSTALL)
    assert (shown.status_code, shown.json()["installation"]["phase"]) == (202, "failed")
    assert page.command.starts == 1

    page.command.update = {"id": "of a terminal", "phase": "failed", "problem": "disk is full"}
    shown = page.client.post(INSTALL).json()["installation"]
    assert (shown["problem"], page.command.starts) == ("disk is full", 1)

    page.client.post(INSTALL)
    assert page.command.starts == 2


def test_a_state_that_became_unreadable_refuses_an_update() -> None:
    page = Page()
    page.command.now("failed", problem="no network")
    page.later(0)
    page.command.output = "not JSON"

    assert page.client.post(INSTALL).status_code == 409
    assert page.command.starts == 0


class _TerminalFailsAfterTheFirstLook(FakeCommand):
    def __init__(self, asked: Event) -> None:
        super().__init__()
        self.now("preparing", step="starting")
        self._asked = asked
        self.waiting: Thread | None = None

    def status(self) -> str:
        said = super().status()
        if self.reads == 1 and self.waiting is not None:
            self.waiting.start()
            assert self._asked.wait(20)
        self.now("failed", problem="no network")
        return said


def test_a_press_that_waited_behind_the_first_look_sees_the_failure(asked: Event) -> None:
    command = _TerminalFailsAfterTheFirstLook(asked)
    page = Page(command)
    command.waiting = Thread(target=page.client.post, args=(INSTALL,))

    shown = page.client.post(INSTALL).json()["installation"]

    command.waiting.join(20)
    assert (shown["phase"], command.reads, command.starts) == ("preparing", 2, 0)


def test_a_failure_after_an_unreadable_state_is_shown_before_another_try() -> None:
    page = Page()
    page.client.post(INSTALL)
    page.command.output = "not JSON"
    assert page.later(1)["phase"] == "none"
    page.command.output = None
    page.command.now("failed", problem="no network")

    shown = page.client.post(INSTALL).json()["installation"]

    assert (shown["problem"], page.command.starts) == ("no network", 1)


class _TerminalFailsFirst(FakeCommand):
    def start(self, after: str | None) -> None:
        self.after = after
        self.update = {"id": "of a terminal", "phase": "failed", "problem": "no network"}
        raise UpdateCommandError("Another update has run in the meantime")


def test_a_terminal_that_fails_before_the_command_has_the_lock_is_shown() -> None:
    command = _TerminalFailsFirst()
    command.now("failed", problem="earlier")
    page = Page(command)
    page.later(0)

    pressed = page.client.post(INSTALL)

    assert command.after == "update-0"
    assert pressed.status_code == 202
    assert pressed.json()["installation"]["problem"] == "no network"


def test_missing_commits_cannot_be_installed_once_the_remote_is_gone() -> None:
    page = Page()
    gone = {"state": "no_remote", "checked_at": page.clock.now()}
    page.version = RunningVersion.model_validate({**dict(page.version), **gone})

    assert "no remote named origin" in _refusal(page)


def test_an_update_is_judged_by_the_comparison_after_the_state_was_read() -> None:
    page = Page()
    command = page.command

    class Rewritten(FakeCommand):
        def status(self) -> str:
            page.version = RunningVersion.model_validate({**dict(page.version), "ahead": 1})
            return command.status()

    late = Rewritten()
    with pytest.raises(UpdateRefusedError, match="commits that main does not have"):
        InstallationService(late, page, page.clock).start()
    assert late.starts == 0


def test_an_update_started_in_a_terminal_is_not_started_again() -> None:
    page = Page()
    assert page.later(0)["phase"] == "none"
    page.command.now("preparing", step="downloading")

    assert page.client.post(INSTALL).json()["installation"]["step"] == "downloading"
    assert page.command.starts == 0


class _TerminalIsFaster(FakeCommand):
    def start(self, after: str | None) -> None:
        self.now("preparing", step="downloading")
        raise UpdateCommandError("Another update is already running")


def test_a_press_that_loses_to_a_terminal_shows_the_update_of_the_terminal() -> None:
    pressed = Page(_TerminalIsFaster()).client.post(INSTALL)

    assert pressed.status_code == 202
    assert pressed.json()["installation"]["step"] == "downloading"


def test_success_is_shown_only_by_the_new_version() -> None:
    page = Page()
    ended = "2026-01-01T10:00:00Z"
    page.command.now("done", to={"commit": NEW}, finishedAt=ended, startAgain=["a"])
    assert page.later(0)["phase"] == "none"

    page.version = RunningVersion.model_validate({**dict(page.version), "commit": NEW})

    shown = page.later(60)
    assert (shown["phase"], shown["short_commit"], shown["finished_at"]) == ("done", NEW[:7], ended)
    assert shown["start_again"] is True
    page.command.now("done", to={"commit": NEW}, startAgain=[])
    shown = page.later(60)
    assert shown["start_again"] is False


def test_work_left_on_the_computer_stays_visible_when_a_later_update_fails() -> None:
    page = Page()
    page.command.now("failed", problem="no network", startAgain=["a"])

    shown = page.later(0)

    assert (shown["phase"], shown["start_again"]) == ("failed", True)


def test_an_outdated_image_is_wanted_until_it_is_built_whatever_the_last_update_did() -> None:
    page = Page()
    page.image_is_outdated = True
    assert page.later(0)["build_image"] is True
    page.command.now("failed", problem="no network")
    assert page.later(30)["build_image"] is True
    page.image_is_outdated = None
    assert page.later(30)["build_image"] is True
    page.command.output = "not JSON"
    assert page.later(30)["build_image"] is True

    page.command.output = None
    page.command.now("preparing", step="downloading")
    page.image_is_outdated = False
    assert page.later(30)["build_image"] is False


def test_what_was_never_read_is_unknown() -> None:
    page = Page()
    page.image_is_outdated = None
    page.command.output = "not JSON"

    shown = page.later(0)

    assert (shown["start_again"], shown["build_image"]) == (None, None)


def test_where_updates_are_off_the_state_is_still_shown() -> None:
    page = Page()
    page.command.can_install = False
    page.command.now("preparing", step="downloading", startAgain=["a"])
    shown = page.later(0)
    assert (shown["step"], shown["start_again"]) == ("downloading", True)
    page.command.now("ready", to={"commit": NEW})
    assert page.later(1)["phase"] == "stuck"
    page.command.now("failed", problem="no network")
    page.later(1)
    assert "npm start" in _refusal(page)


def test_a_failed_update_gives_its_reason_also_when_an_earlier_version_waits() -> None:
    page = Page()
    page.command.now("ready", to={"commit": NEW}, problem="no network")
    shown = page.later(0)
    assert (shown["phase"], "no network" in shown["problem"]) == ("switching", True)

    stuck = page.later(91)
    assert (stuck["phase"], "no network" in stuck["problem"]) == ("stuck", True)
    assert "npm start" in stuck["problem"]


def test_npm_run_backend_only_reads_the_state(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert _command(tmp_path, "true").can_install is True
    monkeypatch.setenv("NIGHTDOKK_UPDATES", "off")
    assert _command(tmp_path, "true").can_install is False


def test_a_state_that_cannot_be_read_for_a_moment_loses_nothing() -> None:
    page = Page()
    page.command.now("ready", to={"commit": NEW}, startAgain=["a"])
    assert page.later(0)["phase"] == "switching"
    page.command.output = "not JSON"
    shown = page.later(80)
    assert (shown["phase"], shown["start_again"]) == ("none", True)

    page.command.output = None
    shown = page.later(30)
    assert (shown["phase"], shown["start_again"]) == ("stuck", True)


def test_an_outdated_image_is_reported_also_where_updates_are_off() -> None:
    page = Page()
    page.image_is_outdated = True
    service = InstallationService(None, page, page.clock, page)

    shown = service.status().installation

    assert (shown.build_image, shown.blocked is None) == (True, False)


def _podman(folder: Path, script: str) -> PodmanSessionImage:
    podman = folder / "podman"
    podman.write_text(f"#!/bin/sh\n{script}\n", encoding="utf-8")
    podman.chmod(0o755)
    containers = folder / "containers"
    containers.mkdir(exist_ok=True)
    (containers / "Containerfile").write_text("FROM base\n", encoding="utf-8")
    return PodmanSessionImage(podman, "session:dev", containers)


def test_the_image_is_compared_by_the_label_of_the_tag_in_use(tmp_path: Path) -> None:
    image = _podman(tmp_path, 'echo "$@" > "$0.asked"; cat "$0.labels"')
    labels = tmp_path / "podman.labels"
    labels.write_text("null", encoding="utf-8")
    assert image.is_outdated() is True
    built = {IMAGE_LABEL: image_source_hash(tmp_path / "containers")}
    labels.write_text(json.dumps(built), encoding="utf-8")
    assert image.is_outdated() is False
    changed = tmp_path / "containers" / "Containerfile"
    changed.write_text("FROM other\n", encoding="utf-8")
    assert image.is_outdated() is False
    restarted = PodmanSessionImage(tmp_path / "podman", "session:dev", changed.parent)
    assert restarted.is_outdated() is True
    asked = (tmp_path / "podman.asked").read_text(encoding="utf-8").split()
    assert (asked[:2], asked[-1]) == (["image", "inspect"], "session:dev")


@pytest.mark.parametrize("script", ["exit 125", "echo broken"])
def test_an_image_that_cannot_be_read_is_not_called_old_or_new(tmp_path: Path, script: str) -> None:
    assert _podman(tmp_path, script).is_outdated() is None


def test_newer_code_in_the_folder_of_a_running_version_asks_for_a_new_start() -> None:
    page = Page()
    page.command.now("already_running", to={"commit": NEW})
    shown = page.later(0)
    assert (shown["phase"], NEW[:7] in shown["problem"]) == ("failed", True)

    page.command.now("already_running", to={"commit": OLD})
    assert page.later(60)["phase"] == "none"


def test_a_failed_update_shows_its_reason_and_can_be_tried_again() -> None:
    page = Page()
    page.command.now("failed", problem="no space left on device")

    shown = page.later(0)

    assert (shown["phase"], shown["problem"]) == ("failed", "no space left on device")
    assert shown["blocked"] is None
    assert page.client.post(INSTALL).status_code == 202
    assert page.command.starts == 1


@pytest.mark.parametrize(
    ("phase", "advice"), [("ready", "has not switched"), ("claimed", "disk"), ("trying", "disk")]
)
def test_a_switch_that_does_not_go_on_is_reported_after_a_while(phase: str, advice: str) -> None:
    page = Page()
    page.command.now(phase, to={"commit": NEW})
    assert page.later(0)["phase"] == "switching"
    assert page.later(80)["phase"] == "switching"

    shown = page.later(11)

    assert shown["phase"] == "stuck"
    assert advice in shown["problem"]
    assert "npm start" in shown["problem"]
    refused = page.client.post(INSTALL)
    assert (refused.status_code, page.command.starts) == (409, 0)


@pytest.mark.parametrize(("read_at", "later"), [(89, 2), (89.8, 0.3)])
def test_a_switch_that_ended_a_moment_ago_is_not_reported_as_stuck(
    read_at: float, later: float
) -> None:
    page = Page()
    began = page.clock.now().isoformat()
    page.command.now("trying", to={"commit": NEW}, readyAt=began)
    assert page.later(read_at)["phase"] == "switching"
    page.command.now("failed", to={"commit": NEW}, readyAt=began, problem="not healthy")

    assert page.later(later)["phase"] != "stuck"
    assert page.later(1)["phase"] == "failed"


def test_a_switch_that_began_long_ago_is_reported_at_the_first_look() -> None:
    page = Page()
    began = page.clock.now()
    page.clock.offset += timedelta(seconds=91)
    for phase in ("ready", "claimed", "trying"):
        page.command.now(phase, to={"commit": NEW}, readyAt=began.isoformat())
        assert page.later(30)["phase"] == "stuck"


def test_a_switch_without_a_time_is_counted_from_the_first_look_through_all_phases() -> None:
    page = Page()
    page.command.now("ready", to={"commit": NEW})
    assert page.later(0)["phase"] == "switching"
    page.command.now("claimed", to={"commit": NEW})
    assert page.later(50)["phase"] == "switching"
    page.command.now("trying", to={"commit": NEW})
    assert page.later(41)["phase"] == "stuck"


def test_the_reason_not_to_update_follows_the_version_shown_beside_it() -> None:
    page = Page()
    assert page.later(0)["blocked"] is None

    page.version = RunningVersion.model_validate({**dict(page.version), "ahead": 1})
    assert "commits that main does not have" in page.later(1)["blocked"]
    page.version = RunningVersion.model_validate({**dict(page.version), "ahead": 0})
    assert page.later(1)["blocked"] is None
    assert page.command.reads == 1


def _refusal(page: Page) -> str:
    shown = page.later(0)["blocked"]
    refused = page.client.post(INSTALL)
    assert (refused.status_code, refused.json()["detail"]) == (409, shown)
    assert page.command.starts == 0
    return shown


def test_a_copy_that_cannot_be_updated_says_why() -> None:
    alone = Page()
    alone.command.supervised = False
    assert "npm start" in _refusal(alone)
    assert "which commit" in _refusal(Page(commit=None))
    assert "commits that main does not have" in _refusal(Page(ahead=1))
    broken = Page()
    broken.command.output = "not JSON"
    assert "cannot be read" in _refusal(broken)


@pytest.mark.parametrize(
    ("state", "reason"),
    [
        ("checking", "is comparing"),
        ("check_failed", "could not be compared"),
        ("no_remote", "no remote named origin"),
    ],
)
def test_without_a_comparison_it_is_not_said_that_nothing_is_missing(
    state: str, reason: str
) -> None:
    page = Page(behind=0)
    page.version = RunningVersion.model_validate({**dict(page.version), "state": state})

    assert reason in _refusal(page)


def test_nothing_is_installed_when_nothing_is_missing() -> None:
    page = Page(behind=0)
    compared = {"state": "up_to_date", "checked_at": page.clock.now()}
    page.version = RunningVersion.model_validate({**dict(page.version), **compared})
    assert page.later(0)["blocked"] is None

    assert page.client.post(INSTALL).status_code == 409
    assert page.command.starts == 0


def test_an_update_that_did_not_start_says_why() -> None:
    page = Page()
    page.command.problem = "database or disk is full"

    refused = page.client.post(INSTALL)

    assert (refused.status_code, refused.json()["detail"]) == (503, "database or disk is full")


def test_an_idle_page_asks_the_command_only_now_and_then() -> None:
    page = Page()
    for _ in range(3):
        page.later(9)
    assert page.command.reads == 1
    page.later(12)
    assert page.command.reads == 2


@pytest.mark.parametrize(
    "headers",
    [{"Origin": "http://example.com"}, {"Host": "example.com"}, {"Origin": "http://localhost:1"}],
)
def test_another_site_in_the_browser_cannot_start_an_update(headers: dict[str, str]) -> None:
    page = Page()

    assert page.client.post(INSTALL, headers=headers).status_code == 403
    assert page.command.starts == 0

    assert page.client.post(INSTALL, headers={"Origin": HERE}).status_code == 202


def test_only_a_connected_device_of_the_network_starts_an_update() -> None:
    page = Page()
    gate = DeviceGate(page.app, DeviceRegistry(page.clock), "device", "the site stops")
    device = TestClient(gate, base_url=f"http://{HOST}", client=("192.168.1.30", 1))
    own = {"Origin": f"http://{HOST}"}

    assert device.post(INSTALL, headers=own).status_code == 403
    assert page.command.starts == 0

    device.post(gate.new_link(), headers=own, follow_redirects=False)
    assert device.post(INSTALL).status_code == 403
    assert page.command.starts == 0
    assert device.post(INSTALL, headers=own).status_code == 202
    assert page.command.starts == 1


def test_the_request_cannot_choose_what_is_installed(tmp_path: Path) -> None:
    said = tmp_path / "arguments"
    command = _command(tmp_path, f'echo "$@" >> "{said}"; [ "$4" = --status ] || echo started')
    page = Page()
    service = InstallationService(_Recorded(page.command, command), page, page.clock)
    app = FastAPI()
    app.include_router(build_updates_router(service))
    client = TestClient(app, base_url=HERE, client=("127.0.0.1", 1))
    chosen = {"to": NEW, "remote": "https://example.com/other.git"}

    assert client.post(INSTALL, params=chosen, json=chosen).status_code == 202

    assert said.read_text() == "scripts/run.mjs update --here --after none\n"


class _Recorded(FakeCommand):
    def __init__(self, shown: FakeCommand, started: NodeUpdateCommand) -> None:
        super().__init__()
        self._shown, self._started = shown, started

    def status(self) -> str:
        return self._shown.status()

    def start(self, after: str | None) -> None:
        self._started.start(after)


def _command(folder: Path, script: str) -> NodeUpdateCommand:
    node = folder / "node"
    node.write_text(f"#!/bin/sh\n{script}\n", encoding="utf-8")
    node.chmod(0o755)
    return NodeUpdateCommand(node, folder, folder, folder / "test.db")


def test_the_update_runs_in_a_session_of_its_own(tmp_path: Path) -> None:
    pid = tmp_path / "pid"
    _command(tmp_path, f'echo $$ > "{pid}"; echo started; exec sleep 60').start(after=None)

    update = int(pid.read_text())
    try:
        assert os.getsid(update) == update != os.getsid(0)
    finally:
        os.killpg(update, signal.SIGKILL)


@pytest.mark.parametrize(
    ("script", "problem"),
    [
        ("echo first >&2; echo 'disk is full' >&2; exit 1", "disk is full"),
        ("exit 3", "exit code 3"),
    ],
)
def test_a_command_that_ends_before_it_begins_gives_its_reason(
    tmp_path: Path, script: str, problem: str
) -> None:
    command = _command(tmp_path, script)
    with pytest.raises(UpdateCommandError, match=problem):
        command.start(after=None)
    with pytest.raises(UpdateCommandError, match=problem):
        command.status()


@pytest.fixture
def started(monkeypatch: pytest.MonkeyPatch) -> list[subprocess.Popen[bytes]]:
    popen: type[subprocess.Popen[bytes]] = subprocess.Popen
    processes: list[subprocess.Popen[bytes]] = []

    def remember(command: tuple[str, ...], **options: Any) -> subprocess.Popen[bytes]:
        process = popen(command, **options)
        processes.append(process)
        return process

    monkeypatch.setattr(subprocess, "Popen", remember)
    return processes


def test_a_command_that_never_begins_is_ended(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, started: list[subprocess.Popen[bytes]]
) -> None:
    monkeypatch.setattr(update_command, "_START_SECONDS", 0.5)

    with pytest.raises(UpdateCommandError, match="did not begin"):
        _command(tmp_path, "exec sleep 60").start(after=None)

    assert started[0].wait(20) == -signal.SIGTERM


def test_a_full_disk_is_the_reason_why_the_command_did_not_start(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def full() -> None:
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(update_command, "TemporaryFile", full)

    with pytest.raises(UpdateCommandError, match="No space left on device"):
        _command(tmp_path, "echo started").start(after=None)


def test_without_node_the_reason_is_given(tmp_path: Path) -> None:
    command = NodeUpdateCommand(None, tmp_path, tmp_path, tmp_path / "test.db")
    for call in (partial(command.start, after=None), command.status):
        with pytest.raises(UpdateCommandError, match="node was not found"):
            call()


def test_the_real_command_reports_what_it_did(
    tmp_path: Path, started: list[subprocess.Popen[bytes]]
) -> None:
    node = shutil.which("node")
    assert node is not None
    command = NodeUpdateCommand(Path(node), REPOSITORY, tmp_path, tmp_path / "test.db")
    before = CommandStatus.model_validate_json(command.status())
    assert (before.supervised, before.update) == (False, None)
    command.start(after=None)
    assert started[-1].wait(60) == 1

    update = CommandStatus.model_validate_json(command.status()).update
    assert update is not None
    assert update.phase == "failed"
    assert update.problem is not None
    assert "git remote failed" in update.problem
