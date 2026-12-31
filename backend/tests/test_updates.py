import os
import subprocess
from collections.abc import Callable
from datetime import timedelta
from pathlib import Path
from select import select
from threading import Event, Thread
from time import monotonic

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters import git as git_adapter
from nightdokk.adapters.code_repository import GitCodeRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.ports import MainComparison, VcsError
from nightdokk.features.updates.service import CheckStoppedError, NpmStart, UpdateService
from support import GIT

START_SCRIPTS = {"scripts/run.mjs": None}


@pytest.fixture(autouse=True)
def own_git_settings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(tmp_path / "no-config"))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    for role in ("AUTHOR", "COMMITTER"):
        monkeypatch.setenv(f"GIT_{role}_NAME", "Test")
        monkeypatch.setenv(f"GIT_{role}_EMAIL", "test@example.com")


def _git(folder: Path, *args: str) -> str:
    done = subprocess.run([GIT, *args], cwd=folder, check=True, capture_output=True, text=True)
    return done.stdout.strip()


def _commit(folder: Path, title: str) -> str:
    _git(folder, "commit", "--allow-empty", "-m", title)
    return _git(folder, "rev-parse", "HEAD")


@pytest.fixture
def origin(tmp_path: Path) -> Path:
    folder = tmp_path / "origin"
    folder.mkdir()
    _git(folder, "init", "-b", "main")
    (folder / "code.py").write_text("first\n", encoding="utf-8")
    _git(folder, "add", "code.py")
    _commit(folder, "Start")
    return folder


@pytest.fixture
def installed(tmp_path: Path, origin: Path) -> Path:
    folder = tmp_path / "installed"
    _git(tmp_path, "clone", str(origin), str(folder))
    return folder


def _service(folder: Path, clock: FakeClock | None = None) -> UpdateService:
    return UpdateService(
        GitCodeRepository(Path(GIT), folder), clock or FakeClock(), NpmStart(START_SCRIPTS)
    )


def _checked(folder: Path) -> UpdateService:
    service = _service(folder)
    service.check_if_due()
    return service


def test_a_version_at_the_tip_of_main_is_up_to_date_only_after_a_check(installed: Path) -> None:
    clock = FakeClock()
    service = _service(installed, clock)
    commit = _git(installed, "rev-parse", "HEAD")
    before = service.status()
    assert (before.state, before.commit, before.checked_at) == ("checking", commit, None)

    service.check_if_due()

    after = service.status()
    assert (after.state, after.commit, after.short_commit) == ("up_to_date", commit, commit[:7])
    assert after.checked_at == clock.now()
    assert after.missing == ()


def test_missing_commits_are_listed_newest_first(origin: Path, installed: Path) -> None:
    second = _commit(origin, "feat: add  a list")
    third = _commit(origin, "fix: repair the list")

    status = _checked(installed).status()

    assert (status.state, status.behind, status.ahead) == ("behind", 2, 0)
    assert [(commit.commit, commit.short_commit, commit.title) for commit in status.missing] == [
        (third, third[:7], "fix: repair the list"),
        (second, second[:7], "feat: add  a list"),
    ]


def test_an_update_brings_the_kinds_of_the_files_that_differ(origin: Path, installed: Path) -> None:
    def change(name: str, text: str | None) -> None:
        file = origin / name
        if text is None:
            file.unlink()
        else:
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding="utf-8")
        _git(origin, "add", "--all")
        _commit(origin, f"Change {name}")

    clock = FakeClock()
    service = _service(installed, clock)

    def brings() -> tuple[str, ...]:
        clock.offset += timedelta(minutes=30)
        service.check_if_due()
        return service.status().brings

    assert brings() == ()
    change("docs/caf\u00e9.md", "text")
    assert (service.status().state, brings()) == ("up_to_date", ())
    assert service.status().state == "behind"
    change("frontend/src/A page.tsx", "page")
    assert brings() == ("page",)
    change("scripts/run.mjs", "start")
    assert brings() == ("page", "start_scripts")
    change("scripts/run.mjs", None)
    change("code.py", None)
    assert brings() == ("page", "code")


@pytest.mark.parametrize(
    ("loaded", "named"), [("on main", False), ("changed here", True), (None, True)]
)
def test_a_new_start_is_named_when_other_scripts_run_than_main_has(
    origin: Path, installed: Path, loaded: str | None, named: bool
) -> None:
    (origin / "scripts").mkdir()
    (origin / "scripts" / "run.mjs").write_text("on main", encoding="utf-8")
    _git(origin, "add", "scripts")
    _commit(origin, "Scripts")
    _git(installed, "pull")
    (origin / "frontend").mkdir()
    (origin / "frontend" / "index.html").write_text("page", encoding="utf-8")
    _git(origin, "add", "frontend")
    _commit(origin, "Page")
    scripts = None
    if loaded is not None:
        file = installed / "loaded.mjs"
        file.write_text(loaded, encoding="utf-8")
        scripts = {"scripts/run.mjs": _git(installed, "hash-object", "loaded.mjs")}
    service = UpdateService(GitCodeRepository(Path(GIT), installed), FakeClock(), NpmStart(scripts))

    service.check_if_due()

    assert service.status().brings == (("page", "start_scripts") if named else ("page",))


def test_own_commits_are_nothing_that_an_update_brings(installed: Path) -> None:
    _git(installed, "mv", "code.py", "other.py")
    _commit(installed, "Only here")

    status = _checked(installed).status()

    assert (status.state, status.brings) == ("diverged", ())


def test_the_count_is_complete_when_the_list_is_cut(origin: Path, installed: Path) -> None:
    start = _git(origin, "rev-parse", "HEAD")
    for number in range(4):
        _commit(origin, f"Change {number}")
    code = GitCodeRepository(Path(GIT), installed)
    latest = code.fetch_main(lambda: False)

    comparison = code.compare_with_main(start, latest, limit=3)

    assert comparison.behind == 4
    assert [commit.title for commit in comparison.missing] == ["Change 3", "Change 2", "Change 1"]


def test_titles_keep_their_letters_in_any_output_encoding(origin: Path, installed: Path) -> None:
    _git(installed, "config", "i18n.logOutputEncoding", "ISO-8859-1")
    _commit(origin, "feat: open the Caf\u00e9")

    status = _checked(installed).status()

    assert [commit.title for commit in status.missing] == ["feat: open the Caf\u00e9"]


def test_the_version_stays_the_one_read_at_startup(origin: Path, installed: Path) -> None:
    old = _git(installed, "rev-parse", "HEAD")
    service = _service(installed)
    _commit(origin, "Newer")
    _git(installed, "pull")

    service.check_if_due()

    assert _git(installed, "rev-parse", "HEAD") != old
    assert (service.status().commit, service.status().state) == (old, "behind")


def test_a_detached_checkout_of_a_main_commit_is_compared_as_usual(
    origin: Path, installed: Path
) -> None:
    _git(installed, "checkout", "--detach")
    assert _checked(installed).status().state == "up_to_date"

    _commit(origin, "Newer")

    assert _checked(installed).status().state == "behind"


def test_a_commit_that_main_does_not_have_is_never_up_to_date(
    origin: Path, installed: Path
) -> None:
    _commit(installed, "Only here")
    ahead = _checked(installed).status()
    assert (ahead.state, ahead.ahead, ahead.behind) == ("diverged", 1, 0)

    _commit(origin, "Only on main")

    both = _checked(installed).status()
    assert (both.state, both.ahead, both.behind) == ("diverged", 1, 1)
    assert [commit.title for commit in both.missing] == ["Only on main"]


def test_changed_files_are_not_up_to_date(origin: Path, installed: Path) -> None:
    (installed / "code.py").write_text("changed\n", encoding="utf-8")
    status = _checked(installed).status()
    assert (status.state, status.has_local_changes) == ("local_changes", True)

    _commit(origin, "Newer")

    status = _checked(installed).status()
    assert (status.state, status.has_local_changes) == ("behind", True)


@pytest.mark.parametrize("flag", ["--assume-unchanged", "--skip-worktree"])
def test_changes_that_git_was_told_to_ignore_are_noticed(installed: Path, flag: str) -> None:
    _git(installed, "update-index", flag, "code.py")
    assert _checked(installed).status().state == "up_to_date"

    (installed / "code.py").write_text("changed\n", encoding="utf-8")

    assert _git(installed, "status", "--porcelain") == ""
    assert _checked(installed).status().state == "local_changes"


def test_a_changed_submodule_that_git_was_told_to_ignore_is_noticed(origin: Path) -> None:
    part = origin / "part"
    _git(origin, "clone", str(origin), str(part))
    (origin / ".gitmodules").write_text(
        '[submodule "part"]\n\tpath = part\n\turl = ./part\n\tignore = all\n', encoding="utf-8"
    )
    _git(origin, "add", "--force", ".gitmodules", "part")
    _commit(origin, "Add a part")
    _git(origin, "remote", "add", "origin", str(origin))
    assert _checked(origin).status().state == "up_to_date"

    _commit(part, "Newer part")

    assert _git(origin, "status", "--porcelain") == ""
    assert _checked(origin).status().state == "local_changes"


def test_reading_the_version_starts_no_file_monitor(installed: Path, tmp_path: Path) -> None:
    started = tmp_path / "started"
    monitor = tmp_path / "monitor"
    monitor.write_text(f"#!/bin/sh\ntouch '{started}'\n", encoding="utf-8")
    monitor.chmod(0o755)
    _git(installed, "config", "core.fsmonitor", str(monitor))

    assert _checked(installed).status().state == "up_to_date"
    assert not started.exists()

    _git(installed, "status")
    assert started.exists()


def test_a_new_file_that_is_only_staged_is_a_change(installed: Path) -> None:
    (installed / "new.py").write_text("new\n", encoding="utf-8")
    assert _checked(installed).status().state == "up_to_date"

    _git(installed, "add", "new.py")

    assert _checked(installed).status().state == "local_changes"


def test_a_checkout_with_a_part_of_the_history_is_not_compared(
    tmp_path: Path, origin: Path
) -> None:
    _commit(origin, "Shared")
    shallow = tmp_path / "shallow"
    _git(tmp_path, "clone", "--depth=1", origin.as_uri(), str(shallow))

    status = _checked(shallow).status()

    assert (status.state, status.ahead, status.behind) == ("check_failed", 0, 0)


def test_reading_the_version_never_fetches_missing_files(origin: Path, tmp_path: Path) -> None:
    folder = tmp_path / "partial"
    _git(origin, "config", "uploadpack.allowFilter", "true")
    _git(origin, "config", "uploadpack.allowAnySHA1InWant", "true")
    _git(tmp_path, "clone", "--filter=tree:0", origin.as_uri(), str(folder))
    assert _checked(folder).status().state == "up_to_date"
    (origin / "code.py").write_text("second\n", encoding="utf-8")
    _git(origin, "add", "code.py")
    second = _commit(origin, "Change")
    tree = _git(origin, "rev-parse", "HEAD^{tree}")
    _git(folder, "fetch", "origin")
    _git(folder, "update-ref", "HEAD", second)
    missing = ("rev-list", "--objects", "--missing=print", "-1", "HEAD")
    assert f"?{tree}" in _git(folder, *missing)

    status = _service(folder).status()

    assert status.state == "unknown_version"
    assert f"?{tree}" in _git(folder, *missing)


def test_a_checkout_that_loses_its_git_folder_never_uses_the_one_around_it(
    origin: Path, installed: Path
) -> None:
    inside = installed / "inside"
    _git(installed, "clone", str(origin), str(inside))
    service = _service(inside)
    (inside / ".git").rename(installed.with_name("lost"))

    service.check_if_due()

    assert service.status().state == "check_failed"
    assert _git(installed, "for-each-ref", "refs/nightdokk") == ""


def test_git_variables_of_the_terminal_do_not_choose_another_repository(
    tmp_path: Path, origin: Path, installed: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    commit = _git(installed, "rev-parse", "HEAD")
    _commit(origin, "Newer")
    other = tmp_path / "other"
    _git(tmp_path, "clone", str(origin), str(other))
    for name, value in (
        ("GIT_COMMON_DIR", other / ".git"),
        ("GIT_OBJECT_DIRECTORY", other / ".git" / "objects"),
        ("GIT_INDEX_FILE", tmp_path / "no-index"),
    ):
        monkeypatch.setenv(name, str(value))

    status = _checked(installed).status()

    assert (status.commit, status.state, status.has_local_changes) == (commit, "behind", False)
    assert not (other / ".git" / "refs" / "nightdokk").exists()


@pytest.mark.parametrize("way", ["replace", "grafts"])
def test_a_local_change_of_history_does_not_count(origin: Path, installed: Path, way: str) -> None:
    newer = _commit(origin, "Newer")
    _git(installed, "fetch", "origin")
    if way == "replace":
        _git(installed, "replace", "--graft", newer)
    else:
        (installed / ".git" / "info" / "grafts").write_text(f"{newer}\n", encoding="utf-8")
    assert _git(installed, "rev-list", "--count", newer) == "1"

    status = _checked(installed).status()

    assert (status.state, status.ahead, status.behind) == ("behind", 0, 1)


def test_a_linked_worktree_is_a_checkout_of_its_own(origin: Path, installed: Path) -> None:
    worktree = installed.with_name("worktree")
    _git(installed, "worktree", "add", "--detach", str(worktree))
    _commit(origin, "Newer")

    assert _checked(worktree).status().state == "behind"


def test_a_repository_without_a_remote_says_so(origin: Path) -> None:
    status = _checked(origin).status()
    assert (status.state, status.checked_at) == ("no_remote", None)
    assert status.commit == _git(origin, "rev-parse", "HEAD")


def test_a_failed_check_replaces_up_to_date_and_is_tried_again_sooner(
    origin: Path, installed: Path
) -> None:
    clock = FakeClock()
    service = _service(installed, clock)
    service.check_if_due()
    checked_at = service.status().checked_at
    away = origin.rename(origin.with_name("away"))

    clock.offset += timedelta(minutes=29)
    service.check_if_due()
    assert service.status().state == "up_to_date"
    clock.offset += timedelta(minutes=1)
    service.check_if_due()
    assert (service.status().state, service.status().checked_at) == ("check_failed", checked_at)

    away.rename(origin)
    _commit(origin, "Newer")
    clock.offset += timedelta(minutes=5)
    service.check_if_due()
    assert service.status().state == "behind"


def test_a_main_that_git_refuses_to_fetch_is_not_up_to_date(
    tmp_path: Path, origin: Path, installed: Path
) -> None:
    clock = FakeClock()
    service = _service(installed, clock)
    service.check_if_due()
    checked = service.status()
    assert checked.state == "up_to_date"
    other = tmp_path / "other"
    other.mkdir()
    _git(other, "init", "-b", "main")
    _commit(other, "Unrelated")
    _commit(other, "Newer")
    shallow = tmp_path / "shallow"
    _git(tmp_path, "clone", "--depth=1", other.as_uri(), str(shallow))
    _git(installed, "remote", "set-url", "origin", shallow.as_uri())

    clock.offset += timedelta(minutes=30)
    service.check_if_due()

    status = service.status()
    assert (status.state, status.checked_at) == ("check_failed", checked.checked_at)


def test_nightdokk_starts_when_the_version_cannot_be_read(
    tmp_path: Path, installed: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def full_disk(_: GitCodeRepository) -> None:
        raise OSError("No space left on device")

    monkeypatch.setattr(GitCodeRepository, "running_code", full_disk)

    client = TestClient(_app(tmp_path, installed))

    assert client.get("/api/updates").json()["state"] == "unknown_version"


def test_a_failed_check_keeps_the_commits_known_to_be_missing(
    origin: Path, installed: Path
) -> None:
    clock = FakeClock()
    service = _service(installed, clock)
    _commit(origin, "Newer")
    service.check_if_due()
    origin.rename(origin.with_name("away"))

    clock.offset += timedelta(minutes=30)
    service.check_if_due()

    status = service.status()
    assert (status.state, status.behind) == ("check_failed", 1)
    assert [commit.title for commit in status.missing] == ["Newer"]


def test_a_removed_remote_keeps_the_last_comparison(origin: Path, installed: Path) -> None:
    clock = FakeClock()
    service = _service(installed, clock)
    _commit(origin, "Newer")
    service.check_if_due()
    known = service.status()
    _git(installed, "remote", "rename", "origin", "elsewhere")

    clock.offset += timedelta(minutes=30)
    service.check_if_due()
    assert service.status().state == "no_remote"
    _git(installed, "remote", "add", "origin", str(origin.with_name("away")))
    clock.offset += timedelta(minutes=30)
    service.check_if_due()

    failed = service.status()
    assert failed.state == "check_failed"
    assert (failed.behind, failed.missing) == (1, known.missing)
    assert failed.checked_at == known.checked_at


def test_a_folder_that_is_not_its_own_checkout_has_no_known_version(installed: Path) -> None:
    inside = installed / "versions" / "next"
    inside.mkdir(parents=True)

    status = _checked(inside).status()

    assert (status.state, status.commit) == ("unknown_version", None)


def _state_of(folder: Path) -> tuple[str, str, str, bytes, bool]:
    return (
        _git(folder, "for-each-ref", "refs/heads", "refs/remotes", "refs/tags"),
        _git(folder, "stash", "list"),
        (folder / ".git" / "HEAD").read_text(encoding="utf-8"),
        (folder / ".git" / "index").read_bytes(),
        (folder / ".git" / "FETCH_HEAD").exists(),
    )


def test_a_check_changes_no_branch_tag_index_or_file(origin: Path, installed: Path) -> None:
    code = installed / "code.py"
    os.utime(code, (1_000_000_000, 1_000_000_000))
    before = _state_of(installed)
    _commit(origin, "Newer")
    _git(origin, "tag", "v1")

    assert _checked(installed).status().state == "behind"

    assert _state_of(installed) == before
    assert code.read_text(encoding="utf-8") == "first\n"


def _slow_remote(installed: Path, tmp_path: Path) -> int:
    alive = tmp_path / "alive"
    os.mkfifo(alive)
    reader = os.open(alive, os.O_RDONLY | os.O_NONBLOCK)
    script = tmp_path / "slow-ssh"
    script.write_text(
        f"#!/bin/sh\nexec 3>'{alive}'\necho started >&3\nsleep 60 &\nwait\n", encoding="utf-8"
    )
    script.chmod(0o700)
    _git(installed, "remote", "set-url", "origin", "ssh://example.invalid/repo")
    _git(installed, "config", "core.sshCommand", str(script))
    _git(installed, "config", "ssh.variant", "ssh")
    return reader


def test_a_fetch_that_hangs_is_given_up_with_its_child_processes(
    installed: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    reader = _slow_remote(installed, tmp_path)
    monkeypatch.setattr(git_adapter, "_NETWORK_SECONDS", 2)
    began = monotonic()

    with pytest.raises(VcsError, match="did not finish in 2 seconds"):
        GitCodeRepository(Path(GIT), installed).fetch_main(lambda: False)

    os.set_blocking(reader, True)
    assert os.read(reader, 100) == b"started\n"
    assert os.read(reader, 100) == b""
    os.close(reader)
    assert monotonic() - began < 20


def test_stopping_ends_a_fetch_that_hangs(installed: Path, tmp_path: Path) -> None:
    reader = _slow_remote(installed, tmp_path)
    service = _service(installed)
    thread = Thread(target=service.keep_checking, daemon=True)
    thread.start()
    assert select([reader], [], [], 20)[0] == [reader]
    os.set_blocking(reader, True)
    assert os.read(reader, 100) == b"started\n"

    began = monotonic()
    service.stop()

    assert os.read(reader, 100) == b""
    assert monotonic() - began < 20
    os.close(reader)
    thread.join(20)
    assert not thread.is_alive()


def test_a_fetch_does_not_start_after_a_stop(
    installed: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    reader = _slow_remote(installed, tmp_path)
    monkeypatch.setattr(git_adapter, "_STOP_CHECK_SECONDS", 3)
    stopped = Event()
    stopped.set()

    with pytest.raises(VcsError, match="was stopped"):
        GitCodeRepository(Path(GIT), installed).fetch_main(stopped.is_set)

    assert os.read(reader, 100) == b""
    os.close(reader)


def test_two_copies_of_nightdokk_do_not_disturb_each_other(origin: Path, installed: Path) -> None:
    first, second = (GitCodeRepository(Path(GIT), installed) for _ in range(2))
    start = _git(installed, "rev-parse", "HEAD")
    older = _commit(origin, "Older")
    fetched_first = first.fetch_main(lambda: False)
    newer = _commit(origin, "Newer")
    fetched_second = second.fetch_main(lambda: False)

    assert (fetched_first, fetched_second) == (older, newer)
    assert first.compare_with_main(start, fetched_first, 9).behind == 1
    assert second.compare_with_main(start, fetched_second, 9).behind == 2
    refs = _git(installed, "for-each-ref", "--format=%(refname)", "refs/nightdokk")
    assert refs == "refs/nightdokk/kept-main"


class _SlowRepository(GitCodeRepository):
    def __init__(self, folder: Path) -> None:
        super().__init__(Path(GIT), folder)
        self.asked, self.answer, self.fetching = Event(), Event(), Event()
        self.ended = False

    def has_remote(self) -> bool:
        self.asked.set()
        return self.answer.wait(20)

    def fetch_main(self, is_stopped: Callable[[], bool]) -> str:
        self.fetching.set()
        deadline = monotonic() + 20
        while not is_stopped() and monotonic() < deadline:
            Event().wait(0.01)
        self.ended = True
        raise VcsError("stopped")


def test_no_fetch_starts_after_a_stop(installed: Path) -> None:
    code = _SlowRepository(installed)
    service = UpdateService(code, FakeClock(), NpmStart(START_SCRIPTS))
    thread = Thread(target=service.keep_checking, daemon=True)
    thread.start()
    assert code.asked.wait(20)

    service.stop()
    code.answer.set()
    thread.join(20)

    assert not thread.is_alive()
    assert not code.fetching.is_set()


def test_a_stop_waits_for_the_fetch_under_way_to_end(installed: Path) -> None:
    code = _SlowRepository(installed)
    code.answer.set()
    service = UpdateService(code, FakeClock(), NpmStart(START_SCRIPTS))
    Thread(target=service.keep_checking, daemon=True).start()
    assert code.fetching.wait(20)

    service.stop()

    assert code.ended


def _app(root: Path, code: Path | None) -> FastAPI:
    return build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(root / "test.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=FakeExecutionNode(),
            providers={"codex": FakeProvider()},
            storage=SessionStorage(root / "sessions", root / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
            code=code,
        ),
    )


def test_the_running_app_checks_in_the_background(
    tmp_path: Path, origin: Path, installed: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    newest = _commit(origin, "Newer")
    checked = Event()
    check = UpdateService.check_if_due

    def check_and_tell(service: UpdateService) -> None:
        check(service)
        checked.set()

    monkeypatch.setattr(UpdateService, "check_if_due", check_and_tell)

    with TestClient(_app(tmp_path, installed)) as client:
        assert checked.wait(20)
        status = client.get("/api/updates").json()

    assert (status["state"], status["behind"]) == ("behind", 1)
    assert status["missing"] == [{"commit": newest, "short_commit": newest[:7], "title": "Newer"}]


def test_a_request_never_fetches(tmp_path: Path, installed: Path) -> None:
    client = TestClient(_app(tmp_path, installed))

    states = [client.get("/api/updates").json()["state"] for _ in range(3)]

    assert states == ["checking"] * 3
    assert _git(installed, "for-each-ref", "refs/nightdokk") == ""


def test_check_now_does_not_wait_for_the_next_check_and_moves_it(
    origin: Path, installed: Path
) -> None:
    clock = FakeClock()
    service = _service(installed, clock)
    service.check_if_due()
    _commit(origin, "Newer")
    clock.offset += timedelta(minutes=20)
    service.check_if_due()
    assert service.status().state == "up_to_date"

    checked = service.check_now()

    assert (checked.state, checked.behind, checked.checked_at) == ("behind", 1, clock.now())
    assert service.status() == checked
    _commit(origin, "Newest")
    clock.offset += timedelta(minutes=29)
    service.check_if_due()
    assert service.status().behind == 1
    clock.offset += timedelta(minutes=1)
    service.check_if_due()
    assert service.status().behind == 2


class _HeldRepository(GitCodeRepository):
    def __init__(self, folder: Path) -> None:
        super().__init__(Path(GIT), folder)
        self.fetched, self.newer_shown = Event(), Event()
        self.comparisons = 0

    def compare_with_main(self, commit: str, latest: str, limit: int) -> MainComparison:
        self.comparisons += 1
        if self.comparisons == 1:
            self.fetched.set()
            self.newer_shown.wait(1)
        return super().compare_with_main(commit, latest, limit)


def test_a_check_under_way_never_replaces_a_newer_result(origin: Path, installed: Path) -> None:
    code = _HeldRepository(installed)
    service = UpdateService(code, FakeClock(), NpmStart(START_SCRIPTS))
    background = Thread(target=service.check_if_due, daemon=True)
    background.start()
    assert code.fetched.wait(20)
    _commit(origin, "Newer")

    pressed = service.check_now()
    code.newer_shown.set()
    background.join(20)

    assert (pressed.state, service.status().state, code.comparisons) == ("behind", "behind", 2)


def test_a_page_checks_now_and_a_page_of_another_site_cannot(
    tmp_path: Path, origin: Path, installed: Path
) -> None:
    here = "http://localhost:8000"
    page = TestClient(_app(tmp_path, installed), base_url=here, client=("127.0.0.1", 50000))
    _commit(origin, "Newer")

    refused = page.post("/api/updates/check", headers={"Origin": "http://example.com"})
    assert (refused.status_code, page.get("/api/updates").json()["state"]) == (403, "checking")

    checked = page.post("/api/updates/check", headers={"Origin": here})
    assert (checked.status_code, checked.json()["behind"]) == (200, 1)
    assert page.get("/api/updates").json() == checked.json()


def test_a_check_that_a_stop_interrupts_does_not_answer_with_the_last_result(
    installed: Path,
) -> None:
    stopping = Event()
    code = GitCodeRepository(Path(GIT), installed)
    service = UpdateService(code, FakeClock(), NpmStart(START_SCRIPTS), stopping.is_set)
    assert service.check_now().state == "up_to_date"
    stopping.set()

    with pytest.raises(CheckStoppedError):
        service.check_now()
