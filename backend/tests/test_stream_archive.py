import gzip
import os
import tracemalloc
from pathlib import Path

import pytest

from nightdokk.app.stream_files import archive_stream

LOG = b"first line\nsecond line\n"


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

    archive_stream(stream, len(LOG))

    assert_archived(stream)


@pytest.mark.parametrize("before", [b"keep me", None])
def test_a_link_at_the_temporary_path_is_not_followed(stream: Path, before: bytes | None) -> None:
    target = stream.with_name("target")
    if before is not None:
        target.write_bytes(before)
    stream.with_name("stream.jsonl.gz.tmp").symlink_to(target)

    archive_stream(stream, len(LOG))

    assert_archived(stream)
    assert (target.read_bytes() if target.exists() else None) == before


@pytest.mark.parametrize(
    ("owner", "step"), [(gzip.GzipFile, "write"), (Path, "replace"), (Path, "unlink")]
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
            archive_stream(stream, len(LOG))

    archive_stream(stream, len(LOG))

    assert_archived(stream)


def test_a_log_larger_than_a_log_can_reach_is_refused(stream: Path) -> None:
    with pytest.raises(OSError, match="larger than"):
        archive_stream(stream, len(LOG) - 1)

    assert stream.read_bytes() == LOG
    assert not stream.with_name("stream.jsonl.gz").exists()


def test_a_log_that_grows_while_it_is_read_is_refused(
    stream: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = os.fstat

    def grow(descriptor: int) -> os.stat_result:
        result = real(descriptor)
        with stream.open("ab") as log:
            log.write(b"more")
        return result

    monkeypatch.setattr(os, "fstat", grow)

    with pytest.raises(OSError, match="larger than"):
        archive_stream(stream, len(LOG))


def test_a_huge_log_is_refused_without_being_read_into_memory(stream: Path) -> None:
    os.truncate(stream, 64 * 1024 * 1024)

    tracemalloc.start()
    try:
        with pytest.raises(OSError, match="larger than"):
            archive_stream(stream, len(LOG))
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()

    assert peak < 8 * 1024 * 1024


@pytest.mark.parametrize(
    "kept",
    [
        gzip.compress(LOG + b"more"),
        gzip.compress(b"other"),
        gzip.compress(LOG)[:-4],
        b"\x1f\x8b\x08\x00" + bytes(6) + b"\xff" * 8,
        b"not an archive",
        gzip.compress(LOG) + bytes(2000) + gzip.compress(b"more"),
    ],
)
def test_an_archive_of_another_log_is_not_replaced(stream: Path, kept: bytes) -> None:
    archive = stream.with_name("stream.jsonl.gz")
    archive.write_bytes(kept)

    with pytest.raises(OSError):
        archive_stream(stream, len(LOG))

    assert archive.read_bytes() == kept
    assert stream.read_bytes() == LOG


def test_an_archive_of_the_same_log_lets_the_log_go(stream: Path) -> None:
    stream.with_name("stream.jsonl.gz").write_bytes(gzip.compress(LOG))

    archive_stream(stream, len(LOG))

    assert_archived(stream)
