import os
import subprocess
import sys
from pathlib import Path

import pytest

from nightdokk.bootstrap import build_app_from_env


@pytest.fixture
def podman_calls(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    calls = tmp_path / "podman-calls"
    binary = tmp_path / "bin" / "podman"
    binary.parent.mkdir()
    binary.write_text(f'#!/bin/sh\necho "$@" >> "{calls}"\necho "[]"\n', encoding="utf-8")
    binary.chmod(0o755)
    monkeypatch.setenv("PATH", f"{binary.parent}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("NIGHTDOKK_SESSION_IMAGE", "image")
    return calls


START = """
from fastapi.testclient import TestClient
from nightdokk.bootstrap import build_app_from_env
with TestClient(build_app_from_env()):
    pass
"""


def start_copy(database: Path) -> None:
    subprocess.run(
        [sys.executable, "-c", START],
        env={**os.environ, "NIGHTDOKK_DB_PATH": str(database)},
        check=True,
    )


def test_each_copy_only_looks_for_its_own_containers(tmp_path: Path, podman_calls: Path) -> None:
    asked: list[set[str]] = []
    for name in ("first", "second", "first"):
        start_copy(tmp_path / name / "dock.db")
        asked.append(set(podman_calls.read_text(encoding="utf-8").splitlines()))
        podman_calls.unlink()
    (first,), (second,), (first_again,) = asked
    assert "label=nightdokk.instance_id=" in first
    assert first != second
    assert first == first_again


def test_a_database_is_used_by_one_copy_at_a_time(
    tmp_path: Path, podman_calls: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = tmp_path / "data" / "dock.db"
    monkeypatch.setenv("NIGHTDOKK_DB_PATH", str(database))
    build_app_from_env()
    with pytest.raises(RuntimeError, match="Another Nightdokk is already using"):
        build_app_from_env()
    assert not podman_calls.exists()
