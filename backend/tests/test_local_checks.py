import re
import subprocess
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from datetime import timedelta
from pathlib import Path
from threading import Event, Thread
from uuid import UUID, uuid4

import pytest

from demo.fakes import NOW, FakeExecutionNode
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.app.check_logs import check_log
from nightdokk.app.session_host import SessionHost
from nightdokk.app.stopping import StartGate
from nightdokk.core.models import OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.ports import ContainerInfo, ContainerSpec, NodeTimeoutError, VcsPort
from nightdokk.core.runs import WorkflowRun, build_runs
from nightdokk.features.local_checks.models import NIGHTDOKK_CHECKS, CheckSet
from nightdokk.features.local_checks.service import (
    RETRY_AFTER,
    STOP_AGAIN_AFTER,
    CheckRuntime,
    CheckSettings,
    LocalChecks,
)
from nightdokk.features.local_checks.sqlite import SqliteCheckRepository
from support import GIT, Lifecycle

SOURCE = Path(__file__).parents[1] / "src" / "nightdokk"


def _git(repo: Path, *args: str) -> str:
    return subprocess.run(
        [GIT, "-c", "user.name=Test", "-c", "user.email=t@example.com", *args],
        cwd=repo,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


class RecordingNode(FakeExecutionNode):
    def __init__(self) -> None:
        super().__init__()
        self.checked_out: list[str] = []
        self.files: list[set[str]] = []

    def start_container(self, spec: ContainerSpec) -> str:
        if spec.provider is None:
            self.checked_out.append(_git(spec.workspace, "rev-parse", "HEAD"))
            self.files.append({path.name for path in spec.workspace.iterdir()})
        return super().start_container(spec)


@dataclass
class Checked:
    lifecycle: Lifecycle
    host: SessionHost
    database: Database
    run_id: UUID
    repo: Path
    node: RecordingNode
    starts: StartGate
    home: Path

    def commit(self, message: str) -> str:
        _git(self.repo, "commit", "--allow-empty", "-m", message)
        return _git(self.repo, "rev-parse", "HEAD")

    def hand_over(self, commit: str) -> None:
        SqliteOrchestratorRepository(self.database).record_head(
            self.run_id, commit, handed_over=True
        )

    def checks(self, time_limit: timedelta = timedelta(minutes=60)) -> LocalChecks:
        host = replace(self.host, execution=self.node)
        settings = CheckSettings(NIGHTDOKK_CHECKS, "test-image", uuid4(), time_limit)
        runtime = CheckRuntime(host, self.starts, lambda job: job())
        return LocalChecks(SqliteCheckRepository(self.database, self.home), runtime, settings)

    def verdicts(self) -> list[tuple[str, int | None]]:
        with self.database.connect() as conn:
            rows = conn.execute(
                "SELECT commit_sha, checks_passed FROM run_commits ORDER BY checks_passed"
            ).fetchall()
        return [tuple(row) for row in rows]

    def stage(self) -> str:
        (run,) = build_runs(SqliteRunRepository(self.database).get_run_records(self.run_id))
        assert isinstance(run, WorkflowRun)
        return run.stage

    def log(self, commit: str) -> str:
        artifacts = self.host.storage.artifacts
        return check_log(artifacts, self.run_id, commit).read_text(encoding="utf-8")


@pytest.fixture
def checked(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Checked:
    database, seed = stored_session
    host = lifecycle[0].host
    run = OrchestratorRun(
        id=uuid4(),
        project_id=seed.project_id,
        node_id=seed.node_id,
        snapshot_id=seed.snapshot_id,
        name="build",
        current_step_id="implement",
        state=OrchestratorRunState.RUNNING,
        created_at=NOW,
        updated_at=NOW,
    )
    SqliteOrchestratorRepository(database).create_run(run)
    repo = host.storage.workspaces.parent
    home = SqliteProjectRepository(database).get_project(seed.project_id).repo_path
    return Checked(lifecycle, host, database, run.id, repo, RecordingNode(), StartGate(), home)


def test_green_checks_on_the_handed_over_commit_are_saved_as_its_verdict(checked: Checked) -> None:
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    checked.node.check_lines = ["$ npm run check:frontend", "all green"]
    checked.node.check_exit_code = 0
    assert checked.stage() == "checks"

    checked.checks().tick()

    assert checked.verdicts() == [(commit, 1)]
    assert checked.node.checked_out == [commit]
    (spec,) = checked.node.checks
    assert spec.command == ("/bin/sh", "-c", NIGHTDOKK_CHECKS.script())
    assert " && npm ci --prefix frontend || exit" in spec.command[-1]
    assert " && npm run check:frontend || exit" in spec.command[-1]
    assert " && npm ci --prefix server || exit" in spec.command[-1]
    assert " && npm run check:server || exit" in spec.command[-1]
    assert spec.egress.hosts == frozenset()
    assert checked.node.launched == []
    assert checked.node.checks_removed == ["check-1"]
    assert not spec.workspace.exists()
    assert "all green" in checked.log(commit)


def test_a_red_check_sends_the_run_back_to_work_and_keeps_its_log(checked: Checked) -> None:
    commit = checked.commit("broken")
    checked.hand_over(commit)
    checked.node.check_lines = ["$ npm run check:frontend", "1 test failed"]
    checked.node.check_exit_code = 1

    checked.checks().tick()

    assert checked.stage() == "work"
    log = checked.log(commit)
    assert "1 test failed" in log
    assert log.endswith("A check failed.\n")


@pytest.mark.parametrize("exit_code", [137, 143, 2])
def test_a_check_set_stopped_in_the_middle_records_no_verdict(
    checked: Checked, exit_code: int
) -> None:
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    checked.node.check_exit_code = exit_code

    checked.checks().tick()

    assert checked.stage() == "checks"
    assert checked.node.checks_removed == ["check-1"]
    assert checked.log(commit).endswith(f"exit code {exit_code}, so no verdict.\n")


def test_checks_left_without_a_verdict_run_again_later_and_after_a_restart(
    checked: Checked,
) -> None:
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    checked.node.interrupt = True
    checks = checked.checks()
    checks.tick()
    assert checked.stage() == "checks"

    checked.node.interrupt = False
    checks.tick()
    assert len(checked.node.checks) == 1

    checked.node.check_exit_code = 0
    checked.checks().tick()
    assert checked.verdicts() == [(commit, 1)]
    assert checked.node.checked_out == [commit, commit]


def test_checks_run_again_after_the_retry_delay(checked: Checked) -> None:
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    checks = checked.checks()
    checks.tick()
    assert checked.stage() == "checks"

    checked.node.check_exit_code = 0
    checked.lifecycle[3].offset = RETRY_AFTER
    checks.tick()

    assert checked.verdicts() == [(commit, 1)]


def test_a_new_commit_needs_its_own_verdict(checked: Checked) -> None:
    first = checked.commit("implemented")
    checked.hand_over(first)
    checked.node.check_exit_code = 0
    checks = checked.checks()
    checks.tick()
    assert checked.verdicts() == [(first, 1)]

    second = checked.commit("changed")
    checked.hand_over(second)
    assert checked.stage() == "checks"
    checked.node.check_exit_code = 1
    checks.tick()

    assert checked.stage() == "work"
    assert checked.node.checked_out == [first, second]
    assert checked.verdicts() == [(second, 0), (first, 1)]


def test_a_commit_that_is_not_handed_over_is_not_checked(checked: Checked) -> None:
    commit = checked.commit("work in progress")
    SqliteOrchestratorRepository(checked.database).record_head(
        checked.run_id, commit, handed_over=False
    )

    checked.checks().tick()

    assert checked.node.checks == []
    assert checked.stage() == "work"


class HangingNode(RecordingNode):
    def __init__(self) -> None:
        super().__init__()
        self.stopping = Event()

    def stop_container(self, container_id: str) -> None:
        self.stopping.set()
        super().stop_container(container_id)

    def inspect_container(self, container_id: str) -> ContainerInfo:
        return replace(super().inspect_container(container_id), running=not self.stopping.is_set())

    def stream_logs(self, container_id: str) -> Iterator[str]:
        yield "still running"
        self.stopping.wait()


@pytest.mark.parametrize("exit_code", [0, 137])
def test_checks_that_do_not_finish_in_time_are_red(checked: Checked, exit_code: int) -> None:
    hanging = HangingNode()
    checked.node = hanging
    commit = checked.commit("slow")
    checked.hand_over(commit)
    hanging.check_exit_code = exit_code

    checked.checks(time_limit=timedelta(0)).tick()

    assert checked.verdicts() == [(commit, 0)]
    assert checked.log(commit).endswith("did not finish within 0:00:00.\n")


class EndedNode(RecordingNode):
    def __init__(self) -> None:
        super().__init__()
        self.time_is_up = Event()

    def stop_container(self, container_id: str) -> None:
        self.time_is_up.set()
        super().stop_container(container_id)

    def inspect_container(self, container_id: str) -> ContainerInfo:
        self.time_is_up.set()
        return super().inspect_container(container_id)

    def stream_logs(self, container_id: str) -> Iterator[str]:
        yield "all green"
        self.time_is_up.wait()


def test_checks_that_ended_in_time_stay_green_while_their_log_is_still_read(
    checked: Checked,
) -> None:
    checked.node = EndedNode()
    commit = checked.commit("just in time")
    checked.hand_over(commit)
    checked.node.check_exit_code = 0

    checked.checks(time_limit=timedelta(0)).tick()

    assert checked.verdicts() == [(commit, 1)]
    assert checked.log(commit).endswith("The checks passed.\n")


class SlowlyLookingNode(EndedNode):
    def __init__(self) -> None:
        super().__init__()
        self.is_looking = False
        self.removal_begins = Event()
        self.looked_during_removal: bool | None = None

    def inspect_container(self, container_id: str) -> ContainerInfo:
        if self.time_is_up.is_set():
            return super().inspect_container(container_id)
        self.is_looking = True
        self.time_is_up.set()
        self.removal_begins.wait(0.5)
        self.is_looking = False
        return super().inspect_container(container_id)

    def remove_container(self, container_id: str) -> None:
        self.looked_during_removal = self.is_looking
        self.removal_begins.set()
        super().remove_container(container_id)


def test_a_check_container_is_removed_only_after_the_last_look_at_it(checked: Checked) -> None:
    node = SlowlyLookingNode()
    checked.node = node
    commit = checked.commit("just in time")
    checked.hand_over(commit)
    node.check_exit_code = 0

    checked.checks(time_limit=timedelta(0)).tick()

    assert node.looked_during_removal is False
    assert checked.verdicts() == [(commit, 1)]


@pytest.mark.parametrize("start_fails", [True, False])
def test_a_check_container_is_in_use_until_it_is_removed_or_its_start_failed(
    checked: Checked, monkeypatch: pytest.MonkeyPatch, *, start_fails: bool
) -> None:
    checked.hand_over(checked.commit("implemented"))
    node, seen = checked.node, list[bool]()
    node.check_exit_code = 0
    start, remove = node.start_container, node.remove_container

    def in_use() -> bool:
        return node.checks[0].session_id in checked.host.in_use

    def start_and_look(spec: ContainerSpec) -> str:
        container = start(spec)
        seen.append(in_use())
        if start_fails:
            raise NodeTimeoutError
        return container

    def look_and_remove(container_id: str) -> None:
        seen.append(in_use())
        remove(container_id)

    monkeypatch.setattr(node, "start_container", start_and_look)
    monkeypatch.setattr(node, "remove_container", look_and_remove)
    checked.checks().tick()

    assert seen == ([True] if start_fails else [True, True])
    assert not in_use()


class StuckNode(RecordingNode):
    def stop_container(self, container_id: str) -> None:
        raise RuntimeError("podman stop failed")


def test_a_failed_stop_still_removes_the_container_and_keeps_the_verdict(
    checked: Checked,
) -> None:
    checked.node = StuckNode()
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    checked.node.check_exit_code = 0

    checked.checks().tick()

    assert checked.verdicts() == [(commit, 1)]
    assert checked.node.checks_removed == ["check-1"]


def test_no_check_container_starts_while_nightdokk_stops(checked: Checked) -> None:
    checked.hand_over(checked.commit("implemented"))
    checked.node.check_exit_code = 0
    checked.starts.stop(0)

    checked.checks().tick()

    assert checked.node.checks == []
    assert checked.stage() == "checks"


def _on_side_branch(checked: Checked, files: dict[str, str]) -> str:
    main = _git(checked.repo, "rev-parse", "--abbrev-ref", "HEAD")
    _git(checked.repo, "checkout", "-q", "-b", "agent")
    for name, text in files.items():
        (checked.repo / name).write_text(text, encoding="utf-8")
    _git(checked.repo, "add", *files)
    commit = checked.commit("agent work")
    _git(checked.repo, "checkout", "-q", main)
    return commit


def test_a_manifest_only_in_the_checked_commit_unlocks_no_host(checked: Checked) -> None:
    commit = _on_side_branch(checked, {"package.json": "{}"})
    checked.hand_over(commit)

    checked.checks().tick()

    (spec,) = checked.node.checks
    assert "package.json" in checked.node.files[0]
    assert spec.egress.hosts == frozenset()


def test_the_checked_commit_is_checked_out_without_hooks_filters_or_global_config(
    checked: Checked, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    commit = _on_side_branch(checked, {".gitattributes": "* filter=evil\n", "code.txt": "x\n"})
    checked.hand_over(commit)
    hooks = tmp_path / "hooks"
    hooks.mkdir()
    hook = hooks / "post-checkout"
    hook.write_text(f"#!/bin/sh\ntouch {tmp_path / 'hooked'}\n", encoding="utf-8")
    hook.chmod(0o755)
    config = tmp_path / "gitconfig"
    smudge = f"touch {tmp_path / 'smudged'}; cat"
    config.write_text(
        f'[core]\n\thooksPath = {hooks}\n[filter "evil"]\n\tsmudge = {smudge}\n',
        encoding="utf-8",
    )
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(config))

    checked.checks().tick()

    assert checked.node.checked_out == [commit]
    assert "code.txt" in checked.node.files[0]
    assert not (tmp_path / "hooked").exists()
    assert not (tmp_path / "smudged").exists()


def test_only_one_check_set_runs_at_a_time(checked: Checked) -> None:
    runs = SqliteOrchestratorRepository(checked.database)
    second = runs.get_run(checked.run_id).validated_copy(id=uuid4())
    runs.create_run(second)
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    replace(checked, run_id=second.id).hand_over(commit)
    checked.node.check_exit_code = 0
    queued: list[Callable[[], None]] = []
    settings = CheckSettings(NIGHTDOKK_CHECKS, "test-image", uuid4())
    host = replace(checked.host, execution=checked.node)
    runtime = CheckRuntime(host, checked.starts, queued.append)
    checks = LocalChecks(SqliteCheckRepository(checked.database, checked.home), runtime, settings)

    checks.tick()
    checks.tick()
    assert len(queued) == 1

    queued[0]()
    checks.tick()
    assert len(queued) == 2


class WaitingNode(HangingNode):
    def __init__(self, *, stop_fails: bool) -> None:
        super().__init__()
        self.reading = Event()
        self.stops = 0
        self.stop_fails = stop_fails

    def stream_logs(self, container_id: str) -> Iterator[str]:
        self.reading.set()
        yield from super().stream_logs(container_id)

    def stop_container(self, container_id: str) -> None:
        self.stops += 1
        if self.stop_fails and self.stops == 1:
            raise RuntimeError("podman stop failed")
        super().stop_container(container_id)


@pytest.mark.parametrize("stop_fails", [False, True])
def test_the_checks_of_a_cancelled_run_stop_and_make_room_for_the_next(
    checked: Checked, *, stop_fails: bool
) -> None:
    node = WaitingNode(stop_fails=stop_fails)
    checked.node = node
    node.check_exit_code = 137
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    checks = checked.checks()
    checking = Thread(target=checks.tick, daemon=True)
    checking.start()
    assert node.reading.wait(5)

    checks.tick()
    assert node.stops == 0

    runs = SqliteOrchestratorRepository(checked.database)
    run = runs.get_run(checked.run_id)
    runs.update_run(run.validated_copy(state=OrchestratorRunState.CANCELLED))
    checks.tick()
    if stop_fails:
        checks.tick()
        assert node.stops == 1
        checked.lifecycle[3].offset = STOP_AGAIN_AFTER
        checks.tick()
    checking.join(5)

    assert not checking.is_alive()
    assert node.checks_removed == ["check-1"]
    assert checked.verdicts() == [(commit, None)]

    second = run.validated_copy(id=uuid4())
    runs.create_run(second)
    replace(checked, run_id=second.id).hand_over(commit)
    checks.tick()
    assert len(node.checks) == 2


def test_checks_do_not_start_for_a_run_that_you_cancel_during_the_clone(
    checked: Checked, monkeypatch: pytest.MonkeyPatch
) -> None:
    commit = checked.commit("implemented")
    checked.hand_over(commit)
    checked.node.check_exit_code = 0
    runs = SqliteOrchestratorRepository(checked.database)
    run = runs.get_run(checked.run_id)
    clone = type(checked.host.vcs).clone_commit

    def clone_while_you_cancel(vcs: VcsPort, source: Path, sha: str, target: Path) -> None:
        clone(vcs, source, sha, target)
        runs.update_run(run.validated_copy(state=OrchestratorRunState.CANCELLED))

    checks = checked.checks()
    with monkeypatch.context() as patch:
        patch.setattr(type(checked.host.vcs), "clone_commit", clone_while_you_cancel)
        checks.tick()

    assert checked.node.checks == []
    assert checked.verdicts() == [(commit, None)]
    assert list((checked.host.storage.workspaces / "checks").iterdir()) == []

    second = run.validated_copy(id=uuid4())
    runs.create_run(second)
    replace(checked, run_id=second.id).hand_over(commit)
    checks.tick()
    assert len(checked.node.checks) == 1


def test_a_check_set_needs_a_command() -> None:
    with pytest.raises(ValueError, match="at least one command"):
        CheckSet(commands=())
    with pytest.raises(ValueError, match="at least one command"):
        CheckSet(commands=((),))


def test_a_red_command_stops_the_script_with_the_red_exit_code(tmp_path: Path) -> None:
    script = CheckSet(
        commands=(("true",), ("sh", "-c", "echo wrong >&2; exit 7"), ("touch", "never"))
    ).script()

    result = subprocess.run(["/bin/sh", "-c", script], cwd=tmp_path, capture_output=True)

    assert result.returncode == 1
    assert result.stdout.decode().splitlines() == [
        "$ true",
        "$ sh -c 'echo wrong >&2; exit 7'",
        "wrong",
    ]
    assert not (tmp_path / "never").exists()


def test_only_the_two_kinds_of_checks_write_a_verdict() -> None:
    writer = re.compile(r"\bSET checks_passed\s*=\s*[?:\d]|record_verdict", re.IGNORECASE)
    writers = sorted(
        path.relative_to(SOURCE).as_posix()
        for path in SOURCE.rglob("*.py")
        if writer.search(path.read_text(encoding="utf-8"))
    )

    assert writers == [
        "features/local_checks/ports.py",
        "features/local_checks/service.py",
        "features/local_checks/sqlite.py",
        "features/request_checks/sqlite.py",
    ]


def test_a_run_in_another_project_is_neither_checked_nor_looped(checked: Checked) -> None:
    checked.hand_over(checked.commit("implemented"))
    elsewhere = replace(checked, home=checked.home.parent / "elsewhere")

    elsewhere.checks().tick()

    assert elsewhere.node.checks == []
    assert not SqliteCheckRepository(checked.database, elsewhere.home).is_checked(checked.run_id)
    assert SqliteCheckRepository(checked.database, checked.home).is_checked(checked.run_id)
