import json
import os
import tempfile
from base64 import b64encode
from collections.abc import Callable, Iterator
from hashlib import sha256
from pathlib import Path
from threading import Event

import pytest

from executor_process import SecretsThroughExecutor, running_executor
from nightdokk.adapters.gitleaks import INSTALLER, Gitleaks
from nightdokk.adapters.host import Completed, LocalHost
from nightdokk.core.ports import AddedText
from nightdokk.core.secret_search import FoundSecret, SecretSearchPort

ROOT = Path(__file__).resolve().parents[2]
TEXTS = [
    AddedText("the message of commit aaaaaaaa", "fix: one\n\nand two"),
    AddedText("app.py:3 (commit aaaaaaaa)", "KEY = 1"),
    AddedText("app.py:4 (commit aaaaaaaa)", "OTHER = 2"),
]


class Program:
    def __init__(self, folder: Path) -> None:
        self.installs = [Completed(0, f"{folder / 'gitleaks'}\n", "")]
        self.exit_code = 0
        self.report: str | None = None
        self.leaks: list[dict[str, object]] = []
        self.skips = False
        self.searched: list[str] = []
        self.commands: list[tuple[str, ...]] = []

    def __call__(self, is_stopped: Callable[[], bool], command: tuple[str, ...]) -> Completed:
        self.commands.append(command)
        if command[0] == "node":
            return self.installs.pop(0)
        report = json.dumps(
            [found for text in Path(command[2]).rglob("text") for found in self._found(text)]
        )
        target = Path(command[command.index("--report-path") + 1])
        target.write_text(report if self.report is None else self.report, encoding="utf-8")
        return Completed(self.exit_code, "", "it broke")

    def _found(self, text: Path) -> list[dict[str, object]]:
        content = text.read_text(encoding="utf-8")
        self.searched.append(content)
        ours = {"RuleID": "ours", "StartLine": len(content.split("\n"))}
        found = [] if self.skips else [*self.leaks, ours]
        return [{**each, "File": str(text)} for each in found]


@pytest.fixture
def program(tmp_path: Path) -> Program:
    (tmp_path / "gitleaks").touch()
    return Program(tmp_path)


def _ready(program: Program) -> Gitleaks:
    search = Gitleaks(program, Path("gitleaks.mjs"))
    search.run(StopsAfter(1))
    assert search.is_ready()
    return search


def test_a_finding_names_the_place_of_its_line(program: Program) -> None:
    program.leaks = [
        {"RuleID": "one", "StartLine": 4},
        {"RuleID": "two", "StartLine": 6, "Secret": "x"},
    ]

    found = _ready(program).find(TEXTS)

    (searched,) = program.searched
    assert searched.split("\n")[1:-2] == ["fix: one", "", "and two", "KEY = 1", "OTHER = 2"]
    assert found == [
        FoundSecret("one", "the message of commit aaaaaaaa"),
        FoundSecret("two", "app.py:4 (commit aaaaaaaa)"),
    ]


def test_a_comment_cannot_switch_the_search_off_and_no_secret_gets_into_the_log(
    program: Program,
) -> None:
    _ready(program).find(TEXTS)

    assert {"--ignore-gitleaks-allow", "--redact"} <= set(program.commands[-1])


@pytest.mark.parametrize(("exit_code", "report"), [(1, "[]"), (0, "{"), (0, "")])
def test_a_search_that_broke_is_never_a_clean_one(
    program: Program, exit_code: int, report: str
) -> None:
    program.exit_code, program.report = exit_code, report

    with pytest.raises(RuntimeError, match="search for secrets"):
        _ready(program).find(TEXTS)


def test_texts_that_gitleaks_skipped_are_not_clean(program: Program) -> None:
    program.skips = True

    with pytest.raises(RuntimeError, match="skipped"):
        _ready(program).find(TEXTS)


def _texts_at_each_look(
    search: Gitleaks, folder: Path, looks: int | None = None
) -> list[int | None]:
    seen: list[int | None] = []

    def is_stopped() -> bool:
        made = list(folder.iterdir())
        seen.append(sum(1 for _ in folder.rglob("text")) if made else None)
        return len(seen) == looks

    search.find([AddedText("the message", "long " * 30_000)], is_stopped)
    return seen


@pytest.fixture
def temporary(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "temporary"
    folder.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    return folder


def test_all_texts_are_cut_before_the_first_one_is_written(
    program: Program, temporary: Path
) -> None:
    assert _texts_at_each_look(_ready(program), temporary) == [*[None] * 4, *range(4)]


@pytest.mark.parametrize("looks", [1, 3, 5, 7])
def test_a_stopped_search_leaves_no_texts_and_starts_no_program(
    program: Program, temporary: Path, looks: int
) -> None:
    search = _ready(program)
    commands = list(program.commands)

    with pytest.raises(RuntimeError, match="stopped"):
        _texts_at_each_look(search, temporary, looks)

    assert list(temporary.iterdir()) == []
    assert program.commands == commands


def test_no_text_of_an_agent_stands_where_a_file_type_is_recognized(program: Program) -> None:
    assert _ready(program).find([AddedText("the message", "%PDF-1.4")]) == []

    assert program.searched[0].index("%PDF") > 33_000


class StopsAfter(Event):
    def __init__(self, waits: int) -> None:
        super().__init__()
        self.waits = waits

    def wait(self, timeout: float | None = None) -> bool:
        self.waits -= 1
        if self.waits <= 0:
            self.set()
        return self.is_set()


def test_an_install_without_a_connection_is_tried_again(program: Program) -> None:
    program.installs.insert(0, Completed(1, "", "fetch failed"))
    search = Gitleaks(program, Path("gitleaks.mjs"))
    assert not search.is_ready()

    search.run(StopsAfter(2))

    assert search.is_ready()
    assert len(program.commands) == 2


def test_a_program_that_disappears_is_installed_again(program: Program, tmp_path: Path) -> None:
    search = _ready(program)
    (tmp_path / "gitleaks").unlink()
    assert not search.is_ready()
    program.installs = [Completed(0, f"{tmp_path / 'again'}\n", "")]
    (tmp_path / "again").touch()

    search.run(StopsAfter(1))

    assert search.is_ready()


def test_a_stop_ends_the_install(program: Program) -> None:
    stopped = Event()
    stopped.set()
    search = Gitleaks(program, Path("gitleaks.mjs"))

    search.run(stopped)

    assert not search.is_ready()
    assert program.commands == []


def _token(number: int = 0) -> str:
    return f"ghp_{sha256(str(number).encode()).hexdigest()[:36]}"


def _file(path: str, content: str) -> list[AddedText]:
    lines = enumerate(content.split("\n"), 1)
    return [
        AddedText(f"the name of {path}", path, path),
        *(AddedText(f"{path}:{number}", line, path) for number, line in lines),
    ]


@pytest.fixture(params=["direct", "through the executor"])
def real(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[SecretSearchPort]:
    installed = list(ROOT.glob(".tools/gitleaks-*/gitleaks"))
    if not installed and "CI" not in os.environ:
        pytest.skip("Install gitleaks: node scripts/security/gitleaks.mjs install")
    if request.param == "through the executor":
        installer = str(ROOT / INSTALLER)
        with running_executor(tmp_path / "data", "--gitleaks-installer", installer) as executor:
            yield SecretsThroughExecutor(executor)
        return
    found = Completed(0, str(installed[0]), "")
    host = LocalHost()

    def run(is_stopped: Callable[[], bool], command: tuple[str, ...]) -> Completed:
        return found if command[0] == "node" else host.run_until(is_stopped, command)

    search = Gitleaks(run, Path("gitleaks.mjs"))
    search.run(StopsAfter(1))
    yield search


KUBERNETES = f"kind: Secret\ndata:\n  password: {b64encode(sha256(b'x').digest()).decode()}"


@pytest.mark.parametrize(
    ("path", "content", "secret"),
    [
        (
            "deploy/secret.yaml",
            KUBERNETES,
            FoundSecret("kubernetes-secret-yaml", "deploy/secret.yaml:1"),
        ),
        ("keys/cert.p12", "one\ntwo", FoundSecret("pkcs12-file", "the name of keys/cert.p12")),
        ("package-lock.json", f"{{\n{_token()}", FoundSecret("github-pat", "package-lock.json:2")),
        ("../..", _token(), FoundSecret("github-pat", "../..:1")),
    ],
)
def test_the_real_program_finds_what_only_a_file_name_tells(
    real: SecretSearchPort, path: str, content: str, secret: FoundSecret
) -> None:
    assert secret in real.find(_file(path, content))


def test_a_secret_in_a_file_name_is_not_repeated(real: SecretSearchPort) -> None:
    path = f"notes/{_token()}.txt"

    found = real.find([*_file(path, _token(1)), *_file("other.txt", _token(2))])

    assert [each.where for each in found] == [
        "the name of a file with a secret in its name",
        "a file with a secret in its name:1",
        "other.txt:1",
    ]


def test_no_secret_hides_where_a_long_text_is_cut(real: SecretSearchPort) -> None:
    rows = [f"{number},{number * 7},name" for number in range(9000)]
    expected = range(0, len(rows), 60)
    for number in expected:
        rows[number] = _token(number)

    found = real.find([AddedText(f"rows.csv:{number}", row) for number, row in enumerate(rows)])

    assert [each.where for each in found] == [f"rows.csv:{number}" for number in expected]


def test_a_long_line_is_searched_to_its_end(real: SecretSearchPort) -> None:
    line = f"{'x ' * 60_000}{_token()} {'y ' * 60_000}{_token(1)}"

    assert real.find([AddedText("app.min.js:1", line)]) == [
        FoundSecret("github-pat", "app.min.js:1")
    ]


def test_rules_of_the_computer_do_not_replace_the_own_ones(
    real: SecretSearchPort, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    (tmp_path / "none.toml").write_text('title = "no rules"\n', encoding="utf-8")
    monkeypatch.setenv("GITLEAKS_CONFIG", str(tmp_path / "none.toml"))

    assert real.find([AddedText("the message", "%PDF-1.4")]) == []
    assert len(real.find([AddedText("the message", _token())])) == 1


@pytest.mark.parametrize("last", ["API_KEY=", "password:", '"token": "'])
def test_an_empty_key_at_the_end_is_no_secret(real: SecretSearchPort, last: str) -> None:
    assert real.find([AddedText(".env.example:1", last)]) == []
