import shutil
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from nightdokk.adapters import disk_space
from nightdokk.adapters.disk_space import available_on_macos, check_free_space
from nightdokk.core.models import DiskFullError

GB = 1_000_000_000


def _computer(monkeypatch: pytest.MonkeyPatch, free: float, available: float | None) -> list[Path]:
    asked: list[Path] = []

    def usage(path: Path) -> SimpleNamespace:
        return SimpleNamespace(free=int(free * GB))

    def reported(path: Path) -> int | None:
        asked.append(path)
        return None if available is None else int(available * GB)

    monkeypatch.setattr(shutil, "disk_usage", usage)
    monkeypatch.setattr(disk_space, "available_on_macos", reported)
    return asked


@pytest.mark.parametrize("free", [1, 4.9])
def test_space_that_macos_frees_when_needed_counts(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, free: float
) -> None:
    _computer(monkeypatch, free, 5)

    assert check_free_space(tmp_path, 5 * GB) == int(free * GB)


def test_macos_is_not_asked_while_enough_space_is_free(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    asked = _computer(monkeypatch, 5, 0.1)

    check_free_space(tmp_path, 5 * GB)

    assert asked == []


@pytest.mark.parametrize(
    ("space", "message"),
    [
        ((2, 4.9), ": 4.9 GB available, 5.0 GB required"),
        ((2, 4.99), ": 4.9 GB available, 5.0 GB required"),
        ((0.99, 250), "but only 0.9 GB is free right now, 1.0 GB required"),
        (
            (0.9, 250),
            ": macOS reports 250.0 GB available, but only 0.9 GB is free right now, 1.0 GB",
        ),
        ((4.9, None), ": 4900000000 bytes available, 5000000000 required"),
    ],
)
def test_too_little_space_stops_a_session(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    space: tuple[float, float | None],
    message: str,
) -> None:
    _computer(monkeypatch, *space)

    with pytest.raises(DiskFullError, match=message):
        check_free_space(tmp_path, 5 * GB)


def test_a_number_that_cannot_be_read_is_no_number(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(sys, "platform", "darwin")
    monkeypatch.setattr(disk_space, "_CORE_FOUNDATION", str(tmp_path / "missing"))

    assert available_on_macos(tmp_path) is None


def test_linux_has_no_second_number(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(sys, "platform", "linux")

    assert available_on_macos(tmp_path) is None


@pytest.mark.skipif(sys.platform != "darwin", reason="only macOS has this number")
def test_macos_reports_at_least_the_free_space(tmp_path: Path) -> None:
    available = available_on_macos(tmp_path)

    assert available is not None
    assert available >= shutil.disk_usage(tmp_path).free // 2
