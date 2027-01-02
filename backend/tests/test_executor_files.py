import os
from pathlib import Path
from uuid import uuid4

import pytest

from executor_process import running_executor
from nightdokk.executor.file_pieces import read_piece

_SESSION = str(uuid4())


def _change_while_read(monkeypatch: pytest.MonkeyPatch, path: Path, times: int) -> None:
    read = os.pread
    left = iter(range(times))

    def read_and_change(descriptor: int, size: int, offset: int) -> bytes:
        found = read(descriptor, size, offset)
        for number in left:
            path.write_bytes(b"new" * (number + 2))
            break
        return found

    monkeypatch.setattr(os, "pread", read_and_change)


def test_a_file_that_changes_while_it_is_read_is_read_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "report"
    path.write_bytes(b"old")
    _change_while_read(monkeypatch, path, 2)
    with path.open("rb") as file:
        piece = read_piece(file, 0, 100)
    assert (piece.content, piece.is_last) == (b"newnewnew", True)


def test_a_file_that_never_stops_changing_is_an_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "report"
    path.write_bytes(b"old")
    _change_while_read(monkeypatch, path, 1000)
    with path.open("rb") as file, pytest.raises(OSError, match="kept changing"):
        read_piece(file, 0, 100)


def test_a_half_written_attachment_is_never_an_artifact_and_goes_at_the_next_start(
    tmp_path: Path,
) -> None:
    half = tmp_path / "uploads" / _SESSION / "notes"
    with running_executor(tmp_path) as executor:
        executor.ask("files.create_folders", session=_SESSION)
        piece = {"session": _SESSION, "name": "notes", "offset": 0, "content": "AAAA"}
        executor.ask("files.write_attachment", **piece, is_last=False)
        assert half.is_file()
    artifacts = tmp_path / "artifacts" / _SESSION
    (artifacts / "report").write_bytes(b"mine")
    with running_executor(tmp_path) as executor:
        executor.ask("executor.echo", lines=[], repeat=0)
        assert list((tmp_path / "uploads").iterdir()) == []
    assert [entry.name for entry in artifacts.iterdir()] == ["report"]


@pytest.mark.skipif(os.geteuid() == 0, reason="Root can read every folder")
def test_a_folder_that_cannot_be_looked_at_is_neither_there_nor_readable(tmp_path: Path) -> None:
    closed = tmp_path / "closed"
    (closed / "tree").mkdir(parents=True)
    closed.chmod(0)
    nothing = {"exists": False, "readable": False}
    try:
        with running_executor(tmp_path / "data") as executor:
            for path in (str(closed / "tree"), f"{tmp_path}\0"):
                assert executor.ask("folder.look", path=path)[0] == nothing
            closed_itself = executor.ask("folder.look", path=str(closed))[0]
    finally:
        closed.chmod(0o700)
    assert closed_itself == {"exists": True, "readable": False}
