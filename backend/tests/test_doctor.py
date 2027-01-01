import fcntl
import json
import os
import shutil
import socket
import sqlite3
import subprocess
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from nightdokk.adapters.host import Completed, LocalHost
from nightdokk.adapters.sqlite.database import Database, lock_file
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.features.doctor import feature
from nightdokk.features.doctor.service import (
    IMAGE_LABEL,
    DoctorSetup,
    image_label,
    image_source_hash,
)
from nightdokk.features.doctor_database.service import database_checks
from nightdokk.features.doctor_database.sqlite import SqliteDatabaseProbe

_NOW = datetime(2026, 12, 21, 12, tzinfo=UTC)
_IMAGE = "localhost/nightdokk-session:dev"
_REPOSITORY = Path(__file__).parents[2]


class _Clock:
    def now(self) -> datetime:
        return _NOW


class _Machine:
    def __init__(self, repository: Path) -> None:
        self.git = Completed(0, "git version 2.50.0\n", "")
        self.podman = Completed(0, "true\n", "")
        self.podman_machine = Completed(0, json.dumps([{"Resources": {"Memory": 8192}}]), "")
        self.store = Completed(0, "100000000000 20000000000\n", "")
        self.commands: list[tuple[str, ...]] = []
        label = {IMAGE_LABEL: image_source_hash(repository / "containers")}
        self.image = Completed(0, json.dumps(label), "")
        self.signed_in = {"claude": True, "codex": True}
        self.sign_in_failure: Completed | None = None
        self.listeners: dict[int, dict[int, tuple[str, str, Path]]] = {}
        self.unnamed_ports: set[int] = set()

    def is_listening(self, port: int) -> bool:
        return port in self.listeners or port in self.unnamed_ports

    def run(self, arguments: tuple[str, ...]) -> Completed:
        self.commands.append(arguments)
        match arguments[:3]:
            case ("git", "--version"):
                return self.git
            case ("podman", "machine", "inspect"):
                return self.podman_machine
            case ("podman", "info", _):
                return self.store if "Store" in arguments[3] else self.podman
            case ("podman", "image", "inspect"):
                return self.image
            case ("node", _, _):
                return self.sign_in_failure or self._sign_ins()
            case ("lsof", "-nP", address):
                return self._holders(int(address.rsplit(":", 1)[1]))
            case ("ps", "-p", pid):
                return Completed(0, f"{self._process(pid)[1]}\n", "")
            case ("lsof", "-a", "-p"):
                return Completed(0, f"p{arguments[3]}\nn{self._process(arguments[3])[2]}\n", "")
            case _:
                raise AssertionError(arguments)

    def _sign_ins(self) -> Completed:
        entries = [{"provider": name, "signed_in": value} for name, value in self.signed_in.items()]
        return Completed(0, json.dumps(entries), "")

    def _holders(self, port: int) -> Completed:
        holders = self.listeners.get(port, {})
        listing = "".join(f"p{pid}\nc{name}\nf7\n" for pid, (name, _, _) in holders.items())
        return Completed(0 if holders else 1, listing, "")

    def _process(self, pid: str) -> tuple[str, str, Path]:
        return next(held[int(pid)] for held in self.listeners.values() if int(pid) in held)


class _Setup:
    def __init__(self, root: Path) -> None:
        self.repository = root / "repository"
        for folder in ("containers", "backend/src/nightdokk", "frontend"):
            (self.repository / folder).mkdir(parents=True)
        (self.repository / "containers" / "Containerfile").write_text("FROM scratch\n")
        self.database = root / "data" / "nightdokk.db"
        self.backups = root / "data" / "backups"
        Database(self.database).migrate()
        SqliteRetentionRepository(Database(self.database)).set_auto_backup(False)
        self.machine = _Machine(self.repository)
        self.platform = "darwin"

    def turn_backups_on(self) -> None:
        SqliteRetentionRepository(Database(self.database)).set_auto_backup(True)

    def doctor_setup(self) -> DoctorSetup:
        return DoctorSetup(
            database=self.database,
            backups=self.backups,
            image=_IMAGE,
            repository=self.repository,
            backend_port=8000,
            frontend_port=5173,
            platform=self.platform,
            session_memory_mb=4096,
        )

    def doctor(self, capsys: pytest.CaptureFixture[str]) -> tuple[int, dict[str, dict[str, str]]]:
        code = feature.run(self.machine, _Clock(), self.doctor_setup(), as_json=True)
        checks = json.loads(capsys.readouterr().out)["checks"]
        return code, {check["name"]: check for check in checks}

    def daily_backup(self, day: str) -> None:
        self.backups.mkdir(exist_ok=True)
        (self.backups / f"daily-{day}.db").touch()


@pytest.fixture
def setup(tmp_path: Path) -> _Setup:
    return _Setup(tmp_path)


def test_a_healthy_setup_passes(setup: _Setup, capsys: pytest.CaptureFixture[str]) -> None:
    code, checks = setup.doctor(capsys)

    assert code == 0
    assert {check["status"] for check in checks.values()} == {"ok"}
    assert list(checks) == [
        "git",
        "podman",
        "session memory",
        "container disk space",
        "session image",
        "database",
        "backups",
        "claude sign-in",
        "codex sign-in",
        "backend port",
        "frontend port",
    ]


@pytest.mark.parametrize(
    ("result", "message"),
    [
        (Completed(127, "", "podman is not installed"), "not installed"),
        (Completed(125, "", "Cannot connect to Podman"), "Cannot connect"),
        (Completed(0, "false\n", ""), "not rootless"),
    ],
)
def test_podman_problems_fail(
    setup: _Setup, capsys: pytest.CaptureFixture[str], result: Completed, message: str
) -> None:
    setup.machine.podman = result

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["podman"]["status"] == "fail"
    assert message in checks["podman"]["message"]
    assert checks["session image"]["status"] == "warn"
    assert checks["sign-ins"]["status"] == "warn"


@pytest.mark.parametrize(("platform", "larger_disk"), [("darwin", True), ("linux", False)])
def test_little_space_for_containers_warns_and_says_what_to_do(
    setup: _Setup, capsys: pytest.CaptureFixture[str], platform: str, larger_disk: bool
) -> None:
    setup.platform = platform
    setup.machine.store = Completed(0, "100000000000 95100000000\n", "")

    code, checks = setup.doctor(capsys)

    check = checks["container disk space"]
    assert (code, check["status"]) == (0, "warn")
    assert check["message"] == "4.9 GB free where Podman keeps containers"
    assert "npm run image:build" in check["fix"]
    assert ("--disk-size" in check["fix"]) == larger_disk


def test_five_gigabytes_for_containers_are_enough(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.machine.store = Completed(0, "100000000000 95000000000\n", "")

    _, checks = setup.doctor(capsys)

    assert checks["container disk space"]["status"] == "ok"


@pytest.mark.parametrize("result", [Completed(125, "", "boom"), Completed(0, "<no value> 1\n", "")])
def test_space_that_cannot_be_read_warns(
    setup: _Setup, capsys: pytest.CaptureFixture[str], result: Completed
) -> None:
    setup.machine.store = result

    _, checks = setup.doctor(capsys)

    assert checks["container disk space"]["status"] == "warn"


def test_a_failed_backup_is_shown(setup: _Setup, capsys: pytest.CaptureFixture[str]) -> None:
    setup.turn_backups_on()
    setup.daily_backup("2026-12-21")
    SqliteRetentionRepository(Database(setup.database)).set_backup_failure("quick_check said no")

    code, checks = setup.doctor(capsys)

    assert (code, checks["backups"]["status"]) == (1, "fail")
    assert checks["backups"]["message"] == "the last backup failed: quick_check said no"


def test_a_failed_switch_on_is_shown_while_backups_are_off(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    SqliteRetentionRepository(Database(setup.database)).set_backup_failure("no room")

    _, checks = setup.doctor(capsys)

    assert checks["backups"]["message"] == "the last backup failed: no room"


def test_a_missing_image_fails(setup: _Setup, capsys: pytest.CaptureFixture[str]) -> None:
    setup.machine.image = Completed(125, "", "image not known")

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["session image"]["status"] == "fail"
    assert "npm run image:build" in checks["session image"]["fix"]
    assert checks["sign-ins"]["status"] == "warn"


def test_an_empty_folder_inside_containers_does_not_change_the_image_hash(setup: _Setup) -> None:
    containers = setup.repository / "containers"
    before = image_source_hash(containers)

    (containers / "cache").mkdir()
    assert image_source_hash(containers) == before

    (containers / "cache" / "hooks.json").write_text("{}", encoding="utf-8")
    assert image_source_hash(containers) != before


@pytest.mark.parametrize("labels", ["null", "{}", json.dumps({IMAGE_LABEL: "old"})])
def test_an_image_from_other_sources_fails_and_is_never_run(
    setup: _Setup, capsys: pytest.CaptureFixture[str], labels: str
) -> None:
    setup.machine.image = Completed(0, labels, "")

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["session image"]["status"] == "fail"
    assert checks["sign-ins"]["status"] == "warn"
    assert not [command for command in setup.machine.commands if command[0] == "node"]


def test_a_changed_containerfile_makes_the_image_stale(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    (setup.repository / "containers" / "Containerfile").write_text("FROM other\n")

    _, checks = setup.doctor(capsys)

    assert checks["session image"]["status"] == "fail"


def test_a_missing_database_warns_and_is_not_created(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.database = setup.database.with_name("absent.db")

    code, checks = setup.doctor(capsys)

    assert code == 0
    assert checks["database"]["status"] == "warn"
    assert not setup.database.exists()


def test_a_file_that_is_no_database_fails(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.database = setup.database.with_name("broken.db")
    setup.database.write_text("not a database, " * 100)

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["database"]["status"] == "fail"
    assert checks["backups"]["status"] == "warn"


def test_a_read_only_database_fails(setup: _Setup, capsys: pytest.CaptureFixture[str]) -> None:
    setup.database.chmod(0o400)

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["database"]["status"] == "fail"


@pytest.mark.parametrize(
    ("statement", "message"),
    [
        (
            "DELETE FROM schema_migrations WHERE name LIKE '%_settings.sql'",
            "not applied",
        ),
        ("INSERT INTO schema_migrations VALUES ('999999999999_new.sql', 'now')", "unknown"),
    ],
)
def test_a_database_of_another_version_fails(
    setup: _Setup, capsys: pytest.CaptureFixture[str], statement: str, message: str
) -> None:
    with closing(sqlite3.connect(setup.database)) as conn, conn:
        conn.execute(statement)

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["database"]["status"] == "fail"
    assert message in checks["database"]["message"]


@pytest.mark.parametrize(
    "case",
    [
        (0, False, "ok"),
        (1, True, "ok"),
        (2, False, "warn"),
        (2, True, "fail"),
        (None, False, "fail"),
    ],
)
def test_backups_must_be_recent_while_nightdokk_runs(
    setup: _Setup, capsys: pytest.CaptureFixture[str], case: tuple[int | None, bool, str]
) -> None:
    age, running, status = case
    setup.turn_backups_on()
    if age is not None:
        setup.daily_backup(str((_NOW - timedelta(days=age)).date()))
    lock = os.open(lock_file(setup.database), os.O_RDWR | os.O_CREAT)
    try:
        if running:
            fcntl.flock(lock, fcntl.LOCK_EX)
        code, checks = setup.doctor(capsys)
    finally:
        os.close(lock)

    assert checks["backups"]["status"] == status
    assert code == (status == "fail")


@pytest.mark.parametrize("day", ["2026-02-30", "2027-01-01"])
def test_a_backup_without_a_real_past_date_is_reported(
    setup: _Setup, capsys: pytest.CaptureFixture[str], day: str
) -> None:
    setup.turn_backups_on()
    setup.daily_backup(str(_NOW.date()))
    setup.daily_backup(day)

    code, checks = setup.doctor(capsys)

    assert code == 0
    assert checks["backups"]["status"] == "warn"
    assert f"daily-{day}.db" in checks["backups"]["message"]
    assert checks["frontend port"]["status"] == "ok"


@pytest.mark.parametrize("day", ["2026-02-30", "2027-01-01"])
def test_such_a_file_does_not_hide_stale_backups(
    setup: _Setup, capsys: pytest.CaptureFixture[str], day: str
) -> None:
    setup.turn_backups_on()
    setup.daily_backup(day)

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["backups"]["status"] == "fail"


def test_a_locked_database_is_busy_and_not_broken(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    with closing(sqlite3.connect(setup.database, isolation_level=None)) as writer:
        writer.execute("BEGIN IMMEDIATE")

        probe = SqliteDatabaseProbe(setup.database, busy_seconds=0)
        database, backups = database_checks(probe, _Clock(), setup.database, setup.backups)

    assert database.status == "warn"
    assert "busy" in database.message
    assert backups.status == "warn"


@pytest.mark.parametrize("signed_in", [(True, False), (False, False)])
def test_signed_out_providers_fail_only_when_none_is_signed_in(
    setup: _Setup, capsys: pytest.CaptureFixture[str], signed_in: tuple[bool, bool]
) -> None:
    setup.machine.signed_in = {"claude": signed_in[0], "codex": signed_in[1]}

    code, checks = setup.doctor(capsys)

    assert code == (not any(signed_in))
    assert checks["codex sign-in"]["status"] == ("warn" if any(signed_in) else "fail")
    assert "npm run auth:codex" in checks["codex sign-in"]["fix"]


def test_a_sign_in_probe_that_breaks_fails(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.machine.sign_in_failure = Completed(1, "", "crun: exec failed")

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert "crun: exec failed" in checks["sign-ins"]["message"]


@pytest.mark.parametrize("output", ["", "not json", "[]", '[{"provider": "claude"}]'])
def test_unreadable_output_is_a_problem_and_not_a_crash(
    setup: _Setup, capsys: pytest.CaptureFixture[str], output: str
) -> None:
    setup.machine.sign_in_failure = Completed(0, output, "")
    setup.machine.podman_machine = Completed(0, output, "")

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["sign-ins"]["status"] == "fail"
    assert checks["session memory"]["status"] == "warn"


@pytest.mark.parametrize("output", ["", "not json", "[1]"])
def test_unreadable_image_labels_are_a_problem(
    setup: _Setup, capsys: pytest.CaptureFixture[str], output: str
) -> None:
    setup.machine.image = Completed(0, output, "")

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["session image"]["status"] == "fail"
    assert checks["sign-ins"]["status"] == "warn"


def test_an_unexpected_answer_from_podman_fails(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.machine.podman = Completed(0, "maybe\n", "")

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert "unexpected answer" in checks["podman"]["message"]


def test_missing_git_fails(setup: _Setup, capsys: pytest.CaptureFixture[str]) -> None:
    setup.machine.git = Completed(127, "", "git is not installed")

    code, checks = setup.doctor(capsys)

    assert code == 1
    assert checks["git"]["status"] == "fail"


def test_a_session_larger_than_the_podman_machine_warns(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.machine.podman_machine = Completed(0, '[{"Resources": {"Memory": 2048}}]', "")

    code, checks = setup.doctor(capsys)

    assert code == 0
    assert checks["session memory"]["status"] == "warn"
    assert "4096 MB" in checks["session memory"]["message"]
    assert "2048 MB" in checks["session memory"]["message"]


def test_linux_has_no_podman_machine_to_compare_with(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.platform = "linux"

    _, checks = setup.doctor(capsys)

    assert checks["session memory"]["status"] == "ok"
    assert "skipped" in checks["session memory"]["message"]
    assert ("podman", "machine", "inspect") not in setup.machine.commands


@pytest.mark.parametrize(
    "holder",
    [
        (8000, "python -m nightdokk --host 127.0.0.1 --port 8000", "backend"),
        (8000, "python -m demo.server", "backend"),
        (5173, "node /x/frontend/node_modules/.bin/vite --open", "frontend"),
        (5173, "node scripts/run.mjs start", "."),
    ],
)
def test_a_port_held_by_nightdokk_passes(
    setup: _Setup, capsys: pytest.CaptureFixture[str], holder: tuple[int, str, str]
) -> None:
    port, command, folder = holder
    setup.machine.listeners[port] = {41: ("app", command, setup.repository / folder)}

    code, checks = setup.doctor(capsys)

    assert code == 0
    assert any(check["message"] == f"{port} is held by Nightdokk" for check in checks.values())


@pytest.mark.parametrize(("name", "port"), [("backend port", 8000), ("frontend port", 5173)])
def test_a_taken_port_warns_with_its_process(
    setup: _Setup, capsys: pytest.CaptureFixture[str], name: str, port: int
) -> None:
    other = ("nginx", "nginx: master process", setup.repository.parent)
    setup.machine.listeners[port] = {77: other}

    code, checks = setup.doctor(capsys)

    assert code == 0
    assert checks[name]["status"] == "warn"
    assert checks[name]["message"] == f"{port} is held by nginx (pid 77)"
    assert "kill 77" in checks[name]["fix"]


def test_a_port_with_a_holder_that_lsof_cannot_see_warns(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.machine.unnamed_ports.add(8000)

    code, checks = setup.doctor(capsys)

    assert code == 0
    assert "cannot be named" in checks["backend port"]["message"]


def test_another_program_named_like_vite_is_not_nightdokk(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    other = ("node", "node /app/node_modules/.bin/vitest --watch", setup.repository / "frontend")
    setup.machine.listeners[5173] = {9: other}

    _, checks = setup.doctor(capsys)

    assert checks["frontend port"]["message"] == "5173 is held by node (pid 9)"


def test_nightdokk_from_another_checkout_is_named(
    setup: _Setup, capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    other = tmp_path / "other"
    (other / "backend/src/nightdokk").mkdir(parents=True)
    held = ("python", "python -m nightdokk --port 8000", other / "backend")
    setup.machine.listeners[8000] = {5: held}

    _, checks = setup.doctor(capsys)

    assert checks["backend port"]["status"] == "warn"
    assert "another checkout" in checks["backend port"]["message"]
    assert str(other.resolve()) in checks["backend port"]["message"]


def test_the_text_output_has_one_line_per_check(
    setup: _Setup, capsys: pytest.CaptureFixture[str]
) -> None:
    setup.machine.podman = Completed(0, "false\n", "")
    feature.run(setup.machine, _Clock(), setup.doctor_setup(), as_json=False)

    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 10
    assert lines[1].startswith("FAIL  podman: Podman is not rootless — fix: ")


def test_the_host_reports_a_listening_port_and_a_missing_program() -> None:
    host = LocalHost()
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        server.listen()
        port = server.getsockname()[1]
        assert host.is_listening(port)
    assert not host.is_listening(port)
    assert host.run(("nightdokk-no-such-program",)).exit_code == 127


def test_a_program_that_ends_during_the_stop_counts_as_stopped() -> None:
    answers = iter([False])

    done = LocalHost().run_until(lambda: next(answers, True), ("true",))

    assert (done.exit_code, done.stderr) == (130, "Nightdokk is stopping")
    assert LocalHost().run_until(lambda: False, ("true",)).exit_code == 0


def test_the_host_refuses_to_run_git() -> None:
    with pytest.raises(ValueError, match="git adapter"):
        LocalHost().run(("git", "status"))
    assert LocalHost().run(("git", "--version")).exit_code == 0


def test_the_build_script_labels_the_image_with_the_same_hash() -> None:
    node = shutil.which("node")
    assert node is not None
    script = (
        "import { IMAGE_LABEL, imageSourceHash } from './scripts/image-label.mjs';"
        "console.log(`${IMAGE_LABEL}=${imageSourceHash()}`);"
    )

    printed = subprocess.run(
        [node, "--input-type=module", "-e", script],
        cwd=_REPOSITORY,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()

    assert printed == image_label(_REPOSITORY)
