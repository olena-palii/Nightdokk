import os
import shutil
import stat
from pathlib import Path

_STREAM_FILES = {"stream.jsonl", "stream.jsonl.gz", "stream.jsonl.gz.tmp", "stream.pending"}


def copy_artifacts(source: Path, destination: Path) -> None:
    fd = os.open(source, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        _copy_artifact_entries(fd, destination)
    finally:
        os.close(fd)


def _copy_artifact_entries(directory: int, destination: Path) -> None:
    for name in os.listdir(directory):
        if name in _STREAM_FILES:
            continue
        metadata = os.stat(name, dir_fd=directory, follow_symlinks=False)
        target = destination / name
        if stat.S_ISDIR(metadata.st_mode):
            child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
            try:
                target.mkdir()
                _copy_artifact_entries(child, target)
            finally:
                os.close(child)
        elif stat.S_ISREG(metadata.st_mode):
            _copy_artifact_file(directory, name, target)


def _copy_artifact_file(directory: int, name: str, target: Path) -> None:
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, "rb") as source:
        if stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            with target.open("xb") as output:
                shutil.copyfileobj(source, output)
