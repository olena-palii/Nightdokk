import ast
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]


def test_models_are_never_copied_without_validation() -> None:
    offenders = [
        f"{path.relative_to(BACKEND)}:{node.lineno}"
        for root in ("src", "tests")
        for path in sorted((BACKEND / root).rglob("*.py"))
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
        if isinstance(node, ast.Attribute) and node.attr == "model_copy"
    ]
    assert offenders == [], f"Use validated_copy(), which re-validates: {offenders}"


_MAY_START_PROCESSES = {
    "adapters/git.py",
    "adapters/host.py",
    "adapters/podman.py",
    "adapters/podman_commands.py",
    "adapters/update_command.py",
}
_PROCESS_MODULES = {"multiprocessing", "pty", "subprocess"}
_OS_STARTERS = ("exec", "spawn", "posix_spawn", "popen", "system", "fork")


def _module_aliases(tree: ast.Module) -> dict[str, str]:
    return {
        alias.asname or alias.name.split(".")[0]: alias.name.split(".")[0]
        for node in ast.walk(tree)
        if isinstance(node, ast.Import)
        for alias in node.names
    }


def _is_starter(module: str | None, name: str) -> bool:
    if module == "os":
        return name.startswith(_OS_STARTERS)
    return module == "asyncio" and name.startswith("create_subprocess")


def _starts_processes(node: ast.AST, aliases: dict[str, str]) -> bool:
    if isinstance(node, ast.Import):
        return any(alias.name.split(".")[0] in _PROCESS_MODULES for alias in node.names)
    if isinstance(node, ast.ImportFrom):
        root = (node.module or "").split(".")[0]
        starred = root in ("os", "asyncio") and any(alias.name == "*" for alias in node.names)
        return (
            starred
            or root in _PROCESS_MODULES
            or any(_is_starter(root, alias.name) for alias in node.names)
        )
    if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
        return _is_starter(aliases.get(node.value.id), node.attr)
    return False


def _process_starts(source: str) -> list[int]:
    tree = ast.parse(source)
    aliases = _module_aliases(tree)
    return [
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.stmt | ast.expr) and _starts_processes(node, aliases)
    ]


def _names_git(source: str) -> bool:
    return any(
        Path(node.value.split()[0]).name == "git"
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.split()
    )


@pytest.mark.parametrize(
    "source",
    [
        "import subprocess as sp",
        "from os import *",
        "from multiprocessing import Process",
        "import pty",
        "from subprocess import run",
        "import os as system\nsystem.system('x')",
        "from os import execv",
        "from asyncio import create_subprocess_exec",
        "from asyncio import create_subprocess_shell as shell",
        "import asyncio as aio\naio.create_subprocess_exec('x')",
    ],
)
def test_every_way_to_start_a_process_is_noticed(source: str) -> None:
    assert _process_starts(source)


@pytest.mark.parametrize("source", ["run(['git', 'status'])", "BINARY = '/usr/bin/git'"])
def test_every_way_to_name_git_is_noticed(source: str) -> None:
    assert _names_git(source)


def test_only_the_git_wrapper_and_podman_start_processes() -> None:
    package = BACKEND / "src" / "nightdokk"
    offenders = [
        f"{path.relative_to(BACKEND)}:{line}"
        for path in sorted(package.rglob("*.py"))
        if path.relative_to(package).as_posix() not in _MAY_START_PROCESSES
        for line in _process_starts(path.read_text(encoding="utf-8"))
    ]
    assert offenders == [], f"Run git through nightdokk.adapters.git: {offenders}"


def _git_paths(source: str) -> list[int]:
    return [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and Path(node.value).is_absolute()
        and Path(node.value).name == "git"
    ]


@pytest.mark.parametrize("path", ["/usr/bin/git", "/opt/homebrew/bin/git"])
def test_a_fixed_path_to_git_is_noticed(path: str) -> None:
    assert _git_paths(f"import subprocess\n\nsubprocess.run([{path!r}, 'status'])") == [3]


def test_tests_use_the_git_on_path() -> None:
    offenders = [
        f"{path.relative_to(BACKEND)}:{line}"
        for path in sorted((BACKEND / "tests").rglob("*.py"))
        if path != Path(__file__).resolve()
        for line in _git_paths(path.read_text(encoding="utf-8"))
    ]
    assert offenders == [], f"Use GIT from support.py, /usr/bin/git is slow on macOS: {offenders}"


@pytest.mark.parametrize("file", ["podman.py", "podman_commands.py"])
def test_the_podman_adapter_never_starts_git(file: str) -> None:
    source = (BACKEND / "src" / "nightdokk" / "adapters" / file).read_text(encoding="utf-8")
    assert not _names_git(source), "Run git through nightdokk.adapters.git"
