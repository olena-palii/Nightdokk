import os
import subprocess
from collections.abc import Callable
from pathlib import Path
from uuid import uuid4

import pytest

from executor_process import workspace_in
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.ports import VcsError, VcsPort
from test_vcs_adapter import GIT

PHRASE = "Acme Rocket"


def _git(cwd: Path, *args: str) -> str:
    done = subprocess.run([GIT, *args], cwd=cwd, check=True, capture_output=True, text=True)
    return done.stdout.strip()


def _init_repo_with_commit(repo: Path) -> None:
    repo.mkdir(parents=True)
    _git(repo, "init", "-b", "main")
    (repo / "README.md").write_text("# test repo\n", encoding="utf-8")
    _git(repo, "add", "README.md")
    _git(repo, "commit", "-m", "initial commit")


@pytest.fixture(autouse=True)
def isolated_identity(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    config = tmp_path / ".gitconfig"
    config.write_text("[diff]\n\tnoprefix = true\n", encoding="utf-8")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(config))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    for role in ("AUTHOR", "COMMITTER"):
        monkeypatch.setenv(f"GIT_{role}_NAME", "Test Person")
        monkeypatch.setenv(f"GIT_{role}_EMAIL", "person@example.org")


def _scan(tmp_path: Path, vcs: VcsPort, work: Callable[[Path], None]) -> list[tuple[str, str]]:
    host = tmp_path / "host"
    _init_repo_with_commit(host)
    (host / "kept.txt").write_text("kept\n", encoding="utf-8")
    (host / f"{PHRASE} old.txt").write_text("old\n", encoding="utf-8")
    _git(host, "add", ".")
    _git(host, "commit", "-m", "base files")
    branch = f"nightdokk/{uuid4()}"
    clone = workspace_in(tmp_path)
    vcs.create_isolated_clone(host, branch, clone)
    work(clone)
    added = vcs.added_by_branch(host, clone, branch).texts
    return [(item.where, item.text) for item in added]


def _commit(clone: Path, message: str = "change") -> None:
    _git(clone, "add", "-A")
    _git(clone, "commit", "--allow-empty", "-m", message)


def test_a_separator_byte_in_a_message_or_a_name_cannot_split_the_output(
    tmp_path: Path, vcs: VcsPort
) -> None:
    def work(clone: Path) -> None:
        (clone / "a\x01b.txt").write_text("plain\n", encoding="utf-8")
        _git(clone, "add", "-A")
        note = clone / "note"
        note.write_text(f"subject\x01\n\n{PHRASE} after the byte\n", encoding="utf-8")
        _git(clone, "commit", "-F", str(note))

    found = _scan(tmp_path, vcs, work)

    assert any(PHRASE in text and where.startswith("the message of") for where, text in found)
    assert any(text == "a\x01b.txt" for _, text in found)


def test_a_merge_commit_shows_what_it_adds_against_its_first_parent(
    tmp_path: Path, vcs: VcsPort
) -> None:
    def work(clone: Path) -> None:
        _git(clone, "checkout", "-b", "side")
        (clone / "side.txt").write_text("side\n", encoding="utf-8")
        _commit(clone, "side work")
        _git(clone, "checkout", "-")
        (clone / "main.txt").write_text("main\n", encoding="utf-8")
        _commit(clone, "main work")
        _git(clone, "merge", "--no-ff", "--no-commit", "side")
        (clone / "kept.txt").write_text(f"kept\n{PHRASE} in the merge\n", encoding="utf-8")
        _commit(clone, "merge side")

    found = _scan(tmp_path, vcs, work)

    assert [text for where, text in found if where.startswith("kept.txt:")] == [
        f"{PHRASE} in the merge"
    ]


def test_a_file_with_a_nul_byte_is_still_read_as_lines(tmp_path: Path, vcs: VcsPort) -> None:
    def work(clone: Path) -> None:
        (clone / "blob.dat").write_bytes(f"head\0\n{PHRASE} here\n".encode())
        _commit(clone)

    found = _scan(tmp_path, vcs, work)

    assert (f"blob.dat:2 (commit {_head(tmp_path)})", f"{PHRASE} here") in found


def _head(tmp_path: Path) -> str:
    return _git(next(tmp_path.glob("data/sessions/*/workspace")), "rev-parse", "HEAD")[:8]


def test_a_type_change_to_a_symlink_is_scanned(tmp_path: Path, vcs: VcsPort) -> None:
    def work(clone: Path) -> None:
        (clone / "kept.txt").unlink()
        os.symlink(PHRASE, clone / "kept.txt")
        _commit(clone)

    found = _scan(tmp_path, vcs, work)

    assert any(where.startswith("kept.txt:") and text == PHRASE for where, text in found)


def test_names_are_read_raw_and_only_for_added_copied_or_renamed_files(
    tmp_path: Path, vcs: VcsPort
) -> None:
    def work(clone: Path) -> None:
        (clone / f"odd\n{PHRASE}.txt").write_text("one\n", encoding="utf-8")
        (clone / f"{PHRASE} old.txt").write_text("old\nmore\n", encoding="utf-8")
        _commit(clone, "add and modify")
        _git(clone, "mv", "kept.txt", f"{PHRASE} renamed.txt")
        _commit(clone, "rename")

    names = [text for where, text in _scan(tmp_path, vcs, work) if where.startswith("the name of")]

    assert f"odd\n{PHRASE}.txt" in names
    assert f"{PHRASE} renamed.txt" in names
    assert f"{PHRASE} old.txt" not in names
    assert "kept.txt" not in names


def test_author_and_committer_name_and_email_have_their_own_places(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, vcs: VcsPort
) -> None:
    monkeypatch.setenv("GIT_COMMITTER_NAME", f"{PHRASE} Committer")
    monkeypatch.setenv("GIT_COMMITTER_EMAIL", "committer@acme-rocket.example")

    def work(clone: Path) -> None:
        author = f"{PHRASE} Author <author@acme-rocket.example>"
        _git(clone, "commit", "--allow-empty", "-m", "change", f"--author={author}")

    found = {(where.rsplit(" of commit", 1)[0], text) for where, text in _scan(tmp_path, vcs, work)}

    assert found >= {
        ("the message", "change"),
        ("the author name", f"{PHRASE} Author"),
        ("the author email", "author@acme-rocket.example"),
        ("the committer name", f"{PHRASE} Committer"),
        ("the committer email", "committer@acme-rocket.example"),
    }


def test_a_merge_shows_only_what_its_author_added_and_not_what_main_brought(
    tmp_path: Path, vcs: VcsPort
) -> None:
    def work(clone: Path) -> None:
        _git(clone, "checkout", "-b", "newest")
        (clone / "kept.txt").write_text("from main\n", encoding="utf-8")
        (clone / "main.txt").write_text("main\n", encoding="utf-8")
        _commit(clone, "main work")
        _git(clone, "checkout", "-")
        (clone / "kept.txt").write_text("from the agent\n", encoding="utf-8")
        _commit(clone, "own work")
        subprocess.run([GIT, "merge", "--no-commit", "newest"], cwd=clone, check=False)
        (clone / "kept.txt").write_text(f"from main\n{PHRASE}\n", encoding="utf-8")
        _commit(clone, "merge main")

    found = _scan(tmp_path, vcs, work)
    merge = f"(commit {_head(tmp_path)})"

    of_merge = [(where, text) for where, text in found if where.endswith(merge)]
    assert of_merge == [(f"kept.txt:2 {merge}", PHRASE)]


@pytest.mark.parametrize(("looks_before", "branch"), [(0, "nowhere"), (1, "main")])
def test_a_stop_before_a_branch_is_looked_up_runs_no_further_git_command(
    tmp_path: Path, looks_before: int, branch: str
) -> None:
    host = tmp_path / "host"
    _init_repo_with_commit(host)
    program, calls = tmp_path / "git", tmp_path / "calls"
    program.write_text(
        f"#!/bin/sh\necho \"$*\" >> '{calls}'\nexec '{GIT}' \"$@\"\n", encoding="utf-8"
    )
    program.chmod(0o755)
    seen: list[str] = []

    def is_stopped() -> bool:
        seen.append(calls.read_text(encoding="utf-8"))
        return len(seen) > looks_before

    with pytest.raises(VcsError, match=f"Reading what {branch} adds was stopped"):
        GitVcsAdapter(program).added_by_branch(host, host, branch, is_stopped)

    assert len(seen) == looks_before + 1
    assert calls.read_text(encoding="utf-8") == seen[-1]
    assert ("show-ref" in seen[-1]) == (looks_before == 1)
    assert "for-each-ref" not in seen[-1]
