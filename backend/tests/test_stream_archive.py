import gzip
import os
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
    [(gzip.GzipFile, "write"), (os, "fsync"), (Path, "replace"), (Path, "unlink")],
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
        with pytest.raises(ValueError, match="over 100 bytes"):
            archive_stream(stream, LIMIT)

    assert stream.exists() is not archived
    assert stream.with_name("stream.jsonl.gz").exists() is archived
    assert not stream.with_name("stream.jsonl.gz.tmp").exists()


def test_a_log_that_grows_past_the_limit_while_it_is_read_is_kept_whole(
    stream: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("nightdokk.app.stream_files._CHUNK_BYTES", 10)
    write = gzip.GzipFile.write
    growths: list[int] = []

    def grow_and_write(target: gzip.GzipFile, data: bytes) -> int:
        growths.append(len(data))
        if len(growths) > 50:
            raise AssertionError("the log is read without an end")
        with stream.open("ab") as log:
            log.write(b"more lines\n")
        return write(target, data)

    monkeypatch.setattr(gzip.GzipFile, "write", grow_and_write)

    with pytest.raises(ValueError, match="over 100 bytes"):
        archive_stream(stream, LIMIT)

    assert sum(growths) == LIMIT
    assert stream.read_bytes() == LOG + b"more lines\n" * len(growths)
    assert not stream.with_name("stream.jsonl.gz").exists()
    assert not stream.with_name("stream.jsonl.gz.tmp").exists()


@pytest.mark.parametrize("keep_existing", [False, True])
def test_only_a_caller_that_keeps_archives_leaves_an_existing_one(
    stream: Path, keep_existing: bool
) -> None:
    archive = stream.with_name("stream.jsonl.gz")
    archive.write_bytes(b"already here")

    if keep_existing:
        with pytest.raises(FileExistsError):
            archive_stream(stream, LIMIT, keep_existing=True)
        assert archive.read_bytes() == b"already here"
        assert stream.read_bytes() == LOG
    else:
        archive_stream(stream, LIMIT)
        assert_archived(stream)
    assert not stream.with_name("stream.jsonl.gz.tmp").exists()
