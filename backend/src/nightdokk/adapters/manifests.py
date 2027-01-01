from collections.abc import Iterator
from pathlib import Path

from nightdokk.core.egress import REGISTRY_HOSTS

MANIFEST_DEPTH = 3
_SKIPPED_FOLDERS = frozenset({"node_modules", "vendor", "target", "dist", "build", "venv"})


def _entries(folder: Path) -> Iterator[Path]:
    return (entry for entry in folder.iterdir() if not entry.is_symlink())


def _searched(entry: Path) -> bool:
    name = entry.name
    return entry.is_dir() and not name.startswith(".") and name not in _SKIPPED_FOLDERS


def manifest_names(workspace: Path) -> frozenset[str]:
    found: set[str] = set()
    folders = [workspace]
    for _ in range(MANIFEST_DEPTH):
        entries = [entry for folder in folders for entry in _entries(folder)]
        found.update(
            entry.name for entry in entries if entry.name in REGISTRY_HOSTS and entry.is_file()
        )
        folders = [entry for entry in entries if _searched(entry)]
    return frozenset(found)
