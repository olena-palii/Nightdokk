import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from nightdokk.core.forbidden import (
    ENV_VAR,
    FALLBACK_MESSAGE,
    MESSAGE_ENV,
    ForbiddenPhrases,
    list_path,
    message_path,
)

GIT = shutil.which("git") or "git"


@pytest.fixture
def phrases_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "phrases.txt"
    path.write_text("# private\n\nAcme Rocket\nZed\n", encoding="utf-8")
    monkeypatch.setenv(ENV_VAR, str(path))
    note = tmp_path / "message.txt"
    note.write_text("Invented note: rewrite it without Rocketry.\n", encoding="utf-8")
    monkeypatch.setenv(MESSAGE_ENV, str(note))
    return path


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    folder = tmp_path / "repo"
    folder.mkdir()
    for args in (
        ["init", "--quiet"],
        ["config", "user.name", "T"],
        ["config", "user.email", "t@e.invalid"],
    ):
        subprocess.run([GIT, *args], cwd=folder, check=True)
    return folder


def run_check(cwd: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "repo_checks.forbidden", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        check=False,
    )


def stage(repo: Path, name: str, text: str) -> None:
    target = repo / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")
    subprocess.run([GIT, "add", name], cwd=repo, check=True)


def test_a_missing_list_passes_every_check(
    tmp_path: Path, repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(ENV_VAR, str(tmp_path / "absent.txt"))
    stage(repo, "a.txt", "Acme Rocket\n")
    message = tmp_path / "msg"
    message.write_text("Acme Rocket\n", encoding="utf-8")

    assert run_check(repo, "staged").returncode == 0
    assert run_check(repo, "message", str(message)).returncode == 0
    assert run_check(repo, "text", "PR title").stdout == ""


def test_the_default_list_is_in_the_config_folder_of_the_home() -> None:
    assert list_path({}) == Path.home() / ".config/nightdokk/forbidden-phrases.txt"
    assert list_path({ENV_VAR: "/x/y.txt"}) == Path("/x/y.txt")
    assert ForbiddenPhrases.load({ENV_VAR: "/nowhere/y.txt"}).rules == ()


@pytest.mark.usefixtures("phrases_file")
def test_an_added_line_is_reported_with_its_file_and_line(repo: Path) -> None:
    stage(repo, "src/a.txt", "fine\nsee acme-rocket here\n")

    result = run_check(repo, "staged")

    assert result.returncode == 1
    assert 'Forbidden mention of "Acme Rocket" in src/a.txt:2' in result.stderr
    assert result.stderr.endswith("\n\nInvented note: rewrite it without Rocketry.\n")
    assert "Zed" not in result.stderr


@pytest.mark.usefixtures("phrases_file")
def test_a_line_that_was_already_committed_is_not_reported_again(repo: Path) -> None:
    (repo / "a.txt").write_text("Acme Rocket\nline\n", encoding="utf-8")
    subprocess.run([GIT, "add", "a.txt"], cwd=repo, check=True)
    subprocess.run([GIT, "commit", "--quiet", "--no-verify", "-m", "base"], cwd=repo, check=True)
    stage(repo, "a.txt", "Acme Rocket\nline\nmore\n")

    assert run_check(repo, "staged").returncode == 0


@pytest.mark.usefixtures("phrases_file")
def test_the_name_of_an_added_file_is_checked(repo: Path) -> None:
    stage(repo, "docs/AcmeRocket_notes.md", "clean\n")

    result = run_check(repo, "staged")

    assert result.returncode == 1
    assert "in the name of docs/AcmeRocket_notes.md" in result.stderr


@pytest.mark.usefixtures("phrases_file")
def test_a_clean_commit_passes(repo: Path) -> None:
    stage(repo, "a.txt", "Zedge and rocket\n")

    assert run_check(repo, "staged").returncode == 0


@pytest.mark.usefixtures("phrases_file")
def test_the_commit_message_is_checked_without_its_comment_lines(tmp_path: Path) -> None:
    message = tmp_path / "msg"
    message.write_text(
        "feat: add a thing\n\nAfter Acme Rocket did it\n# Acme Rocket in a comment\n",
        encoding="utf-8",
    )

    result = run_check(tmp_path, "message", str(message))

    assert result.returncode == 1
    assert 'Forbidden mention of "Acme Rocket" in the commit message, line 3' in result.stderr
    assert "line 4" not in result.stderr

    message.write_text("feat: clean\n# Acme Rocket in a comment\n", encoding="utf-8")
    assert run_check(tmp_path, "message", str(message)).returncode == 0


@pytest.mark.usefixtures("phrases_file")
def test_a_single_line_text_is_named_by_its_label_alone(tmp_path: Path) -> None:
    result = subprocess.run(
        [sys.executable, "-m", "repo_checks.forbidden", "text", "PR title"],
        cwd=tmp_path,
        input="feat: like acme_rocket",
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 1
    assert 'Forbidden mention of "Acme Rocket" in PR title\n' in result.stderr


def test_without_a_message_file_the_neutral_fallback_is_printed(
    phrases_file: Path, repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(MESSAGE_ENV, str(phrases_file.parent / "absent.txt"))
    stage(repo, "a.txt", "Acme Rocket\n")

    assert FALLBACK_MESSAGE in run_check(repo, "staged").stderr


def test_the_default_message_file_is_next_to_the_list() -> None:
    assert message_path({}) == Path.home() / ".config/nightdokk/forbidden-message.txt"
    assert message_path({MESSAGE_ENV: "/x/m.txt"}) == Path("/x/m.txt")
