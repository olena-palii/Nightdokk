import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

import nightdokk
from nightdokk.bootstrap import build_app_from_env, main
from nightdokk.features.doctor.service import IMAGE_LABEL, image_label
from support import GIT

REPOSITORY = Path(__file__).parents[2]


@pytest.fixture
def podman_calls(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    calls = tmp_path / "podman-calls"
    binary = tmp_path / "bin" / "podman"
    binary.parent.mkdir()
    listing = '[ "$1" = network ] || echo "[]"'
    binary.write_text(f'#!/bin/sh\necho "$@" >> "{calls}"\n{listing}\n', encoding="utf-8")
    binary.chmod(0o755)
    monkeypatch.setenv("PATH", f"{binary.parent}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("NIGHTDOKK_SESSION_IMAGE", "image")
    monkeypatch.delenv("NIGHTDOKK_PROJECT_DIR", raising=False)
    return calls


def _taken(podman_calls: Path) -> set[str]:
    calls = set(podman_calls.read_text(encoding="utf-8").splitlines())
    podman_calls.unlink()
    return calls - {"ps --quiet --last 1"}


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
        asked.append(_taken(podman_calls))
    first, second, first_again = asked
    assert {call.split()[0] for call in first} == {"ps", "network"}
    assert all("label=nightdokk.instance_id=" in call for call in first | second)
    assert first.isdisjoint(second)
    assert first == first_again


SHOW_IMAGE = """
from fastapi.testclient import TestClient
from nightdokk.bootstrap import build_app_from_env
from nightdokk.features.doctor import service
app = build_app_from_env()
service.image_source_hash = lambda _: "changed by a git pull"
print(TestClient(app).get("/api/updates/installation").json()["image_command"])
"""


@pytest.mark.parametrize(
    ("source", "project", "command"),
    [
        ("other", REPOSITORY, "npm run image:build -- --here"),
        ("other", REPOSITORY.parent, "npm run image:build"),
        (None, REPOSITORY, "None"),
    ],
)
def test_the_page_learns_how_to_build_an_old_session_image(
    podman_calls: Path, source: str | None, project: Path, command: str
) -> None:
    folder = podman_calls.parent
    podman = folder / "bin" / "podman"
    label = image_label(REPOSITORY) if source is None else f"{IMAGE_LABEL}={source}"
    podman.write_text(f'#!/bin/sh\necho "$@" >> "{podman_calls}"\necho "{label}"\n')

    database = str(folder / "data" / "dock.db")
    folders = {"NIGHTDOKK_DB_PATH": database, "NIGHTDOKK_PROJECT_DIR": str(project)}
    done = subprocess.run(
        [sys.executable, "-c", SHOW_IMAGE],
        env={**os.environ, **folders, "NIGHTDOKK_UPDATES": "on"},
        check=True,
        capture_output=True,
        text=True,
    )

    assert done.stdout.splitlines()[-1] == command
    asked = podman_calls.read_text(encoding="utf-8")
    assert "image exists image\n" in asked


def test_a_database_is_used_by_one_copy_at_a_time(
    tmp_path: Path, podman_calls: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = tmp_path / "data" / "dock.db"
    monkeypatch.setenv("NIGHTDOKK_DB_PATH", str(database))
    build_app_from_env()
    with pytest.raises(RuntimeError, match="Another Nightdokk is already using"):
        build_app_from_env()
    assert not podman_calls.exists()


DESCRIBE = """
import json
import nightdokk
from fastapi.testclient import TestClient
from nightdokk.bootstrap import build_app_from_env
with TestClient(build_app_from_env()) as client:
    projects = client.get("/api/projects").json()
print(json.dumps({"code": nightdokk.__file__, "projects": projects}))
"""


def copy_code(folder: Path) -> Path:
    source = folder / "backend" / "src"
    shutil.copytree(Path(nightdokk.__file__).parent, source / "nightdokk")
    subprocess.run([GIT, "init", "-b", "main", folder], check=True, capture_output=True)
    return source


def projects_seen_by(source: Path, settings: dict[str, str]) -> list[dict[str, Any]]:
    done = subprocess.run(
        [sys.executable, "-c", DESCRIBE],
        env={**os.environ, "PYTHONPATH": str(source), **settings},
        check=True,
        stdout=subprocess.PIPE,
        text=True,
    )
    found = json.loads(done.stdout)
    assert Path(found["code"]).is_relative_to(source)
    return found["projects"]


def test_a_second_code_folder_keeps_the_project_and_the_containers(
    tmp_path: Path, podman_calls: Path
) -> None:
    home = tmp_path / "home"
    own_code = copy_code(home)
    other_code = copy_code(tmp_path / "other")
    database = {"NIGHTDOKK_DB_PATH": str(home / "data" / "nightdokk.db")}

    (project,) = projects_seen_by(other_code, {**database, "NIGHTDOKK_PROJECT_DIR": str(home)})
    assert (project["name"], project["repo_path"]) == ("Nightdokk", str(home))
    asked = _taken(podman_calls)
    assert asked
    assert all("label=nightdokk.instance_id=" in call for call in asked)

    assert projects_seen_by(own_code, database) == [project]
    assert _taken(podman_calls) == asked


@pytest.mark.usefixtures("podman_calls")
@pytest.mark.parametrize("command", [["--host", "127.0.0.1", "--port", "0"], ["doctor"]])
@pytest.mark.parametrize("wrong", ["relative", "/missing-nightdokk-project"])
def test_a_wrong_project_folder_is_refused_before_a_database_is_made(
    command: list[str], wrong: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "relative").mkdir()
    monkeypatch.chdir(tmp_path)
    ports = ["--backend-port", "1", "--frontend-port", "2"] if command == ["doctor"] else []
    monkeypatch.setattr(sys, "argv", ["nightdokk", *command, *ports])
    monkeypatch.setenv("NIGHTDOKK_PROJECT_DIR", wrong)
    monkeypatch.setenv("NIGHTDOKK_DB_PATH", str(tmp_path / "data" / "dock.db"))
    with pytest.raises(RuntimeError, match="NIGHTDOKK_PROJECT_DIR must be an existing absolute"):
        main()
    assert not (tmp_path / "data").exists()
