import json
from collections.abc import Callable
from pathlib import Path
from threading import Event

import pytest

from nightdokk.adapters.gitleaks import Gitleaks
from nightdokk.adapters.host import Completed
from nightdokk.core.ports import AddedText
from nightdokk.core.secret_search import FoundSecret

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
        text = Path(command[2]).read_text(encoding="utf-8")
        self.searched.append(text)
        last = {"RuleID": "ours", "StartLine": len(text.split("\n"))}
        report = json.dumps([] if self.skips else [*self.leaks, last])
        target = Path(command[command.index("--report-path") + 1])
        target.write_text(report if self.report is None else self.report, encoding="utf-8")
        return Completed(self.exit_code, "", "it broke")


@pytest.fixture
def program(tmp_path: Path) -> Program:
    (tmp_path / "gitleaks").touch()
    return Program(tmp_path)


def _ready(program: Program) -> Gitleaks:
    search = Gitleaks(program, Path("gitleaks.mjs"))
    search.run(Event())
    assert search.is_ready()
    return search


def test_a_finding_names_the_place_of_its_line(program: Program) -> None:
    program.leaks = [
        {"RuleID": "one", "StartLine": 4},
        {"RuleID": "two", "StartLine": 6, "Secret": "x"},
    ]

    found = _ready(program).find(TEXTS)

    (searched,) = program.searched
    assert searched.split("\n")[1:-1] == ["fix: one", "", "and two", "KEY = 1", "OTHER = 2"]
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


def test_no_text_of_an_agent_stands_where_a_file_type_is_recognized(program: Program) -> None:
    assert _ready(program).find([AddedText("the message", "%PDF-1.4")]) == []

    assert program.searched[0].index("%PDF") > 33_000


class Passing(Event):
    def wait(self, timeout: float | None = None) -> bool:
        return self.is_set()


def test_an_install_without_a_connection_is_tried_again(program: Program) -> None:
    program.installs.insert(0, Completed(1, "", "fetch failed"))
    search = Gitleaks(program, Path("gitleaks.mjs"))
    assert not search.is_ready()

    search.run(Passing())

    assert search.is_ready()
    assert len(program.commands) == 2


def test_a_stop_ends_the_install(program: Program) -> None:
    stopped = Event()
    stopped.set()
    search = Gitleaks(program, Path("gitleaks.mjs"))

    search.run(stopped)

    assert not search.is_ready()
    assert program.commands == []
