import os
import stat
from pathlib import Path, PurePosixPath
from typing import BinaryIO

from nightdokk.executor.messages import AttachmentPiece, FilePiece

_MODE = 0o600
_TRIES = 5


def check_inner_path(path: str) -> None:
    inner = PurePosixPath(path)
    if inner.is_absolute() or ".." in inner.parts or not inner.parts:
        raise ValueError(f"Not the name of a file inside the folder: {path!r}")


def _version(found: os.stat_result) -> str:
    return f"{found.st_dev}-{found.st_ino}-{found.st_size}-{found.st_mtime_ns}-{found.st_ctime_ns}"


def read_piece(file: BinaryIO, offset: int, size: int) -> FilePiece:
    for _ in range(_TRIES):
        before = _version(os.fstat(file.fileno()))
        content = os.pread(file.fileno(), size, offset)
        found = os.fstat(file.fileno())
        if _version(found) == before:
            is_last = offset + len(content) >= found.st_size
            return FilePiece(version=before, content=content, is_last=is_last)
    raise OSError("The file kept changing while it was read")


def _add_piece(upload: Path, offset: int, content: bytes) -> None:
    how = os.O_CREAT | os.O_EXCL if offset == 0 else os.O_NONBLOCK
    descriptor = os.open(upload, os.O_WRONLY | os.O_NOFOLLOW | how, _MODE)
    with os.fdopen(descriptor, "wb") as output:
        found = os.fstat(output.fileno())
        if not stat.S_ISREG(found.st_mode) or found.st_size != offset:
            raise OSError(f"The attachment changed while it was written: {upload.name}")
        output.seek(offset)
        output.write(content)


def write_piece(upload: Path, target: Path, piece: AttachmentPiece) -> None:
    if piece.offset == 0:
        upload.parent.mkdir(exist_ok=True)
        upload.unlink(missing_ok=True)
    _add_piece(upload, piece.offset, piece.content)
    if not piece.is_last:
        return
    try:
        os.link(upload, target, follow_symlinks=False)
    finally:
        upload.unlink()
