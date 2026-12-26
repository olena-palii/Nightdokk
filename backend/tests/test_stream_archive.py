import gzip
import os
import shutil
from pathlib import Path
from threading import Thread

import pytest

from nightdokk.app.stream_files import archive_stream

LOG = b"first line\nsecond line\n"
LIMIT = 100


@pytest.fixture
def stream(tmp_path: Path) -> Path:
    path = tmp_path / "stream.jsonl"
    path.write_bytes(LOG)
    return path


def assert_archived(stream: Path) -> None:
    archive = stream.with_name("stream.jsonl.gz")
    assert not archive.is_symlink()
    assert gzip.decompress(archive.read_bytes()) == LOG
    assert not stream.exists()
    assert not stream.with_name("stream.jsonl.gz.tmp").is_symlink()
    assert not stream.with_name("stream.jsonl.gz.tmp").exists()


def test_a_leftover_temporary_file_is_replaced(stream: Path) -> None:
    stream.with_name("stream.jsonl.gz.tmp").write_bytes(b"half of an archive")

    archive_stream(stream, LIMIT)

    assert_archived(stream)


@pytest.mark.parametrize("before", [b"keep me", None])
def test_a_link_at_the_temporary_path_is_not_followed(stream: Path, before: bytes | None) -> None:
    target = stream.with_name("target")
    if before is not None:
        target.write_bytes(before)
    stream.with_name("stream.jsonl.gz.tmp").symlink_to(target)

    archive_stream(stream, LIMIT)

    assert_archived(stream)
    assert (target.read_bytes() if target.exists() else None) == before


@pytest.mark.parametrize(
    ("owner", "step"),
    [(shutil, "copyfileobj"), (os, "fsync"), (Path, "replace"), (Path, "unlink")],
)
def test_an_interrupted_archive_can_be_repeated(
    stream: Path, monkeypatch: pytest.MonkeyPatch, owner: object, step: str
) -> None:
    real = getattr(owner, step)

    def die(*args: object, **kwargs: object) -> None:
        if step == "unlink" and args[0] != stream:
            real(*args, **kwargs)
            return
        raise OSError("Nightdokk died")

    with monkeypatch.context() as patch:
        patch.setattr(owner, step, die)
        with pytest.raises(OSError, match="died"):
            archive_stream(stream, LIMIT)

    archive_stream(stream, LIMIT)

    assert_archived(stream)


def test_a_pipe_in_place_of_the_log_is_refused_without_waiting(stream: Path) -> None:
    stream.unlink()
    os.mkfifo(stream)
    refused: list[ValueError] = []

    def archive() -> None:
        try:
            archive_stream(stream, LIMIT)
        except ValueError as exc:
            refused.append(exc)

    thread = Thread(target=archive, daemon=True)
    thread.start()
    thread.join(5)

    assert not thread.is_alive()
    assert len(refused) == 1
    assert stream.is_fifo()
    assert not stream.with_name("stream.jsonl.gz").exists()


@pytest.mark.parametrize(("size", "archived"), [(100, True), (101, False)])
def test_a_log_over_the_limit_is_refused_and_kept(stream: Path, size: int, archived: bool) -> None:
    os.truncate(stream, size)

    if archived:
        archive_stream(stream, LIMIT)
    else:
        with pytest.raises(ValueError, match="at most 100 bytes"):
            archive_stream(stream, LIMIT)

    assert stream.exists() is not archived
    assert stream.with_name("stream.jsonl.gz").exists() is archived
