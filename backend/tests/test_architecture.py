import ast
import re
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
    "adapters/podman_live.py",
    "adapters/podman_running.py",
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


_CONTAINER_CALLS = {
    "start_container",
    "stop_container",
    "remove_container",
    "discard_container",
    "release_network",
}
_MAY_CHANGE_CONTAINERS = {
    "app/containers.py",
    "app/session_executor.py",
    "app/node_gate.py",
    "features/local_checks/service.py",
}
_STOPS_OF_A_SESSION = {"stop_all"}


def _uses(source: str, names: set[str]) -> bool:
    return any(
        isinstance(node, ast.Attribute) and node.attr in names
        for node in ast.walk(ast.parse(source))
    )


def _app_files_that_use(names: set[str]) -> set[str]:
    root = BACKEND / "src" / "nightdokk"
    return {
        path.relative_to(root).as_posix()
        for folder in ("app", "features")
        for path in (root / folder).rglob("*.py")
        if _uses(path.read_text(encoding="utf-8"), names)
    }


def test_only_the_executor_changes_the_containers_of_a_session() -> None:
    assert _app_files_that_use(_CONTAINER_CALLS) == _MAY_CHANGE_CONTAINERS
    assert _app_files_that_use(_STOPS_OF_A_SESSION) == {"app/session_executor.py"}


_STATE_OF_A_CLI = re.compile(r"/home/agent/|nightdokk-[\w{}]+-state|(^|/)\.(claude|codex|gemini)\b")


def _text(node: ast.AST) -> str:
    match node:
        case ast.Constant(value=str(text)):
            return text
        case ast.JoinedStr(values=parts):
            return "".join(_text(part) for part in parts)
        case ast.FormattedValue():
            return "{}"
        case _:
            return ""


def _state_names(source: str) -> set[int]:
    return {
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Constant | ast.JoinedStr) and _STATE_OF_A_CLI.search(_text(node))
    }


@pytest.mark.parametrize(
    "name",
    [
        "'/home/agent/.claude'",
        "'nightdokk-codex-state'",
        "f'nightdokk-{provider}-state'",
        "f'/home/agent/{folder}'",
        "home / '.gemini'",
    ],
)
def test_a_name_of_the_state_of_a_cli_is_noticed(name: str) -> None:
    assert _state_names(f"import os\n\nmount = {name}") == {3}


def test_only_the_agent_files_know_where_a_cli_keeps_its_state() -> None:
    package = BACKEND / "src" / "nightdokk"
    offenders = [
        f"{path.relative_to(BACKEND)}:{line}"
        for path in sorted(package.rglob("*.py"))
        if path.parent != package / "adapters" / "agent_files"
        for line in sorted(_state_names(path.read_text(encoding="utf-8")))
    ]
    assert offenders == [], f"Ask nightdokk.adapters.agent_files: {offenders}"


_DISK_LIBRARIES = {"gzip", "os", "shutil", "stat", "tempfile"}
_DISK_CALLS = {
    "chmod",
    "exists",
    "glob",
    "is_dir",
    "is_file",
    "is_symlink",
    "iterdir",
    "lstat",
    "mkdir",
    "read_bytes",
    "read_text",
    "rename",
    "resolve",
    "rglob",
    "rmdir",
    "stat",
    "touch",
    "unlink",
    "walk",
    "write_bytes",
    "write_text",
}
_STILL_ON_THE_DISK = {
    "app/check_logs.py",
    "app/log_archive.py",
    "app/retention.py",
    "app/sign_ins.py",
    "app/stream_files.py",
    "core/forbidden.py",
}


def _touches_the_disk(source: str) -> bool:
    for node in ast.walk(ast.parse(source)):
        match node:
            case ast.Import(names=names):
                modules = {alias.name.split(".")[0] for alias in names}
            case ast.ImportFrom(module=str(module)):
                modules = {module.split(".")[0]}
            case ast.Call(func=ast.Name(id="open")):
                return True
            case ast.Call(func=ast.Attribute(attr="open"), args=[] | [ast.Constant(), *_]):
                return True
            case _:
                continue
        if modules & _DISK_LIBRARIES:
            return True
    return _uses(source, _DISK_CALLS)


@pytest.mark.parametrize(
    "source",
    [
        "import os",
        "from shutil import rmtree",
        "folder.is_dir()",
        "folder.stat()",
        "open(path)",
        "path.open()",
        "path.open('rb')",
    ],
)
def test_every_way_to_touch_the_disk_is_noticed(source: str) -> None:
    assert _touches_the_disk(source)


def test_the_decisions_leave_the_disk_to_the_executor() -> None:
    package = BACKEND / "src" / "nightdokk"
    found = {
        path.relative_to(package).as_posix()
        for folder in ("app", "core", "features/local_checks")
        for path in (package / folder).rglob("*.py")
        if _touches_the_disk(path.read_text(encoding="utf-8"))
    }
    assert found == _STILL_ON_THE_DISK, "Ask a port in nightdokk.core.ports"


def _modules(source: str) -> set[str]:
    nodes = list(ast.walk(ast.parse(source)))
    plain = {alias.name for node in nodes if isinstance(node, ast.Import) for alias in node.names}
    return plain | {node.module or "." for node in nodes if isinstance(node, ast.ImportFrom)}


def test_the_messages_to_the_executor_use_no_other_code_of_nightdokk() -> None:
    folder = BACKEND / "src" / "nightdokk" / "executor"
    described = ("code_messages.py", "git_messages.py", "github_messages.py")
    used = {
        file: {
            module
            for module in _modules((folder / file).read_text(encoding="utf-8"))
            if module.startswith((".", "nightdokk"))
        }
        for file in (*described, "fields.py", "messages.py", "schema.py")
    }
    assert used == {
        "code_messages.py": {"nightdokk.executor.fields"},
        "fields.py": set(),
        "git_messages.py": {"nightdokk.executor.fields"},
        "github_messages.py": {"nightdokk.executor.fields"},
        "messages.py": {
            "nightdokk.executor.code_messages",
            "nightdokk.executor.fields",
            "nightdokk.executor.git_messages",
            "nightdokk.executor.github_messages",
        },
        "schema.py": {"nightdokk.executor.fields", "nightdokk.executor.messages"},
    }
