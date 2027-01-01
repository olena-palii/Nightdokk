import os
import shutil
import subprocess
from collections.abc import Callable, Generator, Mapping, Sequence
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory, TemporaryFile
from time import monotonic
from typing import NamedTuple

from nightdokk.adapters.host import kill_group
from nightdokk.core.ports import VcsError

_NEVER_PROMPT = {"GIT_TERMINAL_PROMPT": "0"}

_NEVER_ASK = _NEVER_PROMPT | {
    "GCM_INTERACTIVE": "never",
    "GIT_ASKPASS": "",
    "SSH_ASKPASS_REQUIRE": "never",
}

_ON_GITHUB = {
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_GRAFT_FILE": os.devnull,
    "GIT_NO_REPLACE_OBJECTS": "1",
    "LC_ALL": "C",
}

_ON_GITHUB_SETTINGS = (
    "advice.graftFileDeprecated=false",
    "core.hooksPath=/dev/null",
    "credential.helper=",
    "credential.https://github.com.helper=!gh auth git-credential",
    "protocol.ext.allow=never",
    "push.followTags=false",
    "push.gpgSign=false",
    "push.recurseSubmodules=no",
)

_CHOOSES_REPOSITORY = {
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_DIR",
    "GIT_INDEX_FILE",
    "GIT_NAMESPACE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_REPLACE_REF_BASE",
    "GIT_SHALLOW_FILE",
    "GIT_WORK_TREE",
}

_NETWORK_SECONDS = 60.0
_LONG_SECONDS = 900.0
_LONG = {"fetch", "push", "checkout"}
_STOP_CHECK_SECONDS = 0.2

_CLONE_ENVIRONMENT = _NEVER_PROMPT | {
    "GIT_ATTR_NOSYSTEM": "1",
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_NO_LAZY_FETCH": "1",
    "GIT_NO_REPLACE_OBJECTS": "1",
    "LC_ALL": "C",
}

_CLONE_OVERRIDES = (
    "core.askPass=",
    "core.attributesFile=/dev/null",
    "core.editor=",
    "core.excludesFile=/dev/null",
    "core.fsmonitor=false",
    "core.hooksPath=/dev/null",
    "core.pager=cat",
    "core.quotePath=false",
    "core.precomposeUnicode=true",
    "core.untrackedCache=false",
    "credential.helper=",
    "protocol.ext.allow=never",
)

_CONTENT_FLAGS = ("--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty")

_CLONE_COMMANDS: Mapping[str, tuple[str, ...]] = {
    "diff": _CONTENT_FLAGS,
    "log": _CONTENT_FLAGS,
    "show-ref": (),
    "status": ("--ignore-submodules=dirty",),
}

_FORMAT_DEFAULTS = {"objectformat": "sha1", "refstorage": "files"}

_KNOWN_FORMATS = {"objectformat": ("sha1", "sha256"), "refstorage": ("files", "reftable")}


def _run(command: list[str], cwd: Path, environment: Mapping[str, str], args: Sequence[str]) -> str:
    shown = f"git {' '.join(args)}"
    try:
        result = subprocess.run(
            command,
            cwd=cwd,
            env=dict(environment),
            stdin=subprocess.DEVNULL,
            capture_output=True,
            check=False,
        )
    except OSError as exc:
        raise VcsError(f"{shown} failed to execute: {exc}") from exc

    if result.returncode != 0:
        raise VcsError(f"{shown} failed: {result.stderr.decode(errors='replace').strip()}")
    return result.stdout.decode(errors="replace")


def _wait_for(
    process: subprocess.Popen[bytes], shown: str, is_stopped: Callable[[], bool], seconds: float
) -> int:
    deadline = monotonic() + seconds
    while True:
        try:
            return process.wait(timeout=_STOP_CHECK_SECONDS)
        except subprocess.TimeoutExpired:
            if is_stopped():
                raise VcsError(f"{shown} was stopped") from None
            if monotonic() >= deadline:
                raise VcsError(f"{shown} did not finish in {seconds:g} seconds") from None


class _Program(NamedTuple):
    command: list[str]
    cwd: Path
    environment: Mapping[str, str]
    seconds: float | None = None


def _run_over_network(
    program: _Program, args: Sequence[str], is_stopped: Callable[[], bool]
) -> str:
    shown = f"git {' '.join(args)}"
    if is_stopped():
        raise VcsError(f"{shown} was stopped")
    with TemporaryFile() as said, TemporaryFile() as errors:
        try:
            process = subprocess.Popen(
                program.command,
                cwd=program.cwd,
                env=dict(program.environment),
                stdin=subprocess.DEVNULL,
                stdout=said,
                stderr=errors,
                start_new_session=True,
            )
        except OSError as exc:
            raise VcsError(f"{shown} failed to execute: {exc}") from exc
        try:
            seconds = _NETWORK_SECONDS if program.seconds is None else program.seconds
            exit_code = _wait_for(process, shown, is_stopped, seconds)
        except BaseException:
            kill_group(process)
            raise
        if exit_code != 0:
            errors.seek(0)
            raise VcsError(f"{shown} failed: {errors.read().decode(errors='replace').strip()}")
        said.seek(0)
        return said.read().decode(errors="replace")


def _clone_environment(home: Path) -> dict[str, str]:
    return _CLONE_ENVIRONMENT | {"PATH": os.environ.get("PATH", ""), "HOME": str(home)}


class _Place(NamedTuple):
    home: Path
    git_dir: Path
    work_tree: Path


def _isolated(git_binary: Path, place: _Place, args: Sequence[str], shown: Sequence[str]) -> str:
    overrides = [argument for setting in _CLONE_OVERRIDES for argument in ("-c", setting)]
    full = [str(git_binary), "--no-pager", *overrides, *args]
    environment = _clone_environment(place.home) | {
        "GIT_DIR": str(place.git_dir),
        "GIT_WORK_TREE": str(place.work_tree),
    }
    return _run(full, place.home, environment, shown)


def _agent_entry(git_dir: Path, name: str, is_expected: Callable[[Path], bool]) -> Path | None:
    path = git_dir / name
    if not path.exists(follow_symlinks=False):
        return None
    if path.is_symlink() or not is_expected(path):
        raise VcsError(f"Unexpected kind of file in an agent's clone: {path}")
    return path


def _required_entry(git_dir: Path, name: str, is_expected: Callable[[Path], bool]) -> Path:
    path = _agent_entry(git_dir, name, is_expected)
    if path is None:
        raise VcsError(f"Missing in an agent's clone: {git_dir / name}")
    return path


def _stop_on_unreadable(error: OSError) -> None:
    raise VcsError(f"Cannot read an agent's clone: {error}") from error


def _shared_directory(git_dir: Path, name: str) -> Path:
    directory = _required_entry(git_dir, name, Path.is_dir)
    for parent, folders, files in os.walk(directory, onerror=_stop_on_unreadable):
        for path in (Path(parent, entry) for entry in (*folders, *files)):
            if path.is_symlink() or not (path.is_dir() or path.is_file()):
                raise VcsError(f"Unexpected kind of file in an agent's clone: {path}")
    return directory.resolve()


def _refuse_alternates(git_dir: Path) -> None:
    for name in ("alternates", "http-alternates"):
        path = git_dir / "objects" / "info" / name
        if path.exists(follow_symlinks=False):
            raise VcsError(f"An agent's clone may not borrow objects from elsewhere: {path}")


def _private_config(settings: Mapping[str, str]) -> str:
    version = settings.get("core.repositoryformatversion", "0")
    if version not in ("0", "1"):
        raise VcsError(f"Unsupported repository format version: {version!r}")
    extensions: dict[str, str] = {}
    for name, default in _FORMAT_DEFAULTS.items():
        value = settings.get(f"extensions.{name}", default)
        if value not in _KNOWN_FORMATS[name]:
            raise VcsError(f"Unsupported extensions.{name}: {value!r}")
        if value != default:
            extensions[name] = value
    core = f"[core]\n\trepositoryformatversion = {1 if extensions else 0}\n\tbare = false\n"
    lines = "".join(f"\t{name} = {value}\n" for name, value in extensions.items())
    return core + (f"[extensions]\n{lines}" if extensions else "")


def _read_clone_config(git_binary: Path, git_dir: Path, cwd: Path) -> dict[str, str]:
    config = _required_entry(git_dir, "config", Path.is_file)
    args = ["config", "--file", str(config), "--no-includes", "--list", "-z"]
    listing = _run([str(git_binary), *args], cwd, _clone_environment(cwd), args)
    entries = (entry.partition("\n") for entry in listing.split("\0") if entry)
    return {name: value for name, _, value in entries}


def _mirror(source: Path, repository: Path, settings: Mapping[str, str]) -> None:
    git_dir = repository / ".git"
    git_dir.mkdir()
    (git_dir / "config").write_text(_private_config(settings), encoding="utf-8")
    shutil.copyfile(_required_entry(source, "HEAD", Path.is_file), git_dir / "HEAD")
    for name in ("objects", "refs"):
        (git_dir / name).symlink_to(_shared_directory(source, name))
    if settings.get("extensions.refstorage") == "reftable":
        (git_dir / "reftable").symlink_to(_shared_directory(source, "reftable"))
    _refuse_alternates(source)
    for name in ("packed-refs", "shallow"):
        if (shared := _agent_entry(source, name, Path.is_file)) is not None:
            (git_dir / name).symlink_to(shared.resolve())
    for name in ["index", *(path.name for path in source.glob("sharedindex.*"))]:
        if (index := _agent_entry(source, name, Path.is_file)) is not None:
            shutil.copy2(index, git_dir / name)


class CloneGit:
    def __init__(self, git_binary: Path, clone: Path, repository: Path) -> None:
        self._git = git_binary
        self._clone = clone
        self.repository = repository

    def run(self, command: str, args: Sequence[str] = ()) -> str:
        if command not in _CLONE_COMMANDS:
            raise VcsError(f"git {command} is not allowed on an agent's clone")
        arguments = [command, *_CLONE_COMMANDS[command], *args]
        place = _Place(self.repository, self.repository / ".git", self._clone)
        return _isolated(self._git, place, arguments, [command, *args])

    def uncommitted_changes(self) -> str:
        info = _agent_entry(self._clone / ".git", "info", Path.is_dir)
        excludes = _agent_entry(info, "exclude", Path.is_file) if info else None
        if excludes is not None:
            copied = self.repository / ".git" / "info"
            copied.mkdir(exist_ok=True)
            shutil.copyfile(excludes, copied / "exclude")
        return self.run("status", ["--porcelain"])

    def setting(self, name: str) -> str | None:
        return _read_clone_config(self._git, self._clone / ".git", self.repository).get(name)


class Git:
    def __init__(self, git_binary: Path) -> None:
        self._git = git_binary

    def run(self, args: Sequence[str], cwd: Path) -> str:
        return _run([str(self._git), *args], cwd, os.environ | _NEVER_PROMPT, args)

    def run_in_scratch(self, git_dir: Path, args: Sequence[str]) -> str:
        home = git_dir.parent
        return _isolated(self._git, _Place(home, git_dir, home), args, args)

    def run_on_github(
        self, args: Sequence[str], folder: Path, is_stopped: Callable[[], bool]
    ) -> str:
        environment = os.environ | _NEVER_ASK | _ON_GITHUB
        settings = [argument for setting in _ON_GITHUB_SETTINGS for argument in ("-c", setting)]
        command = [str(self._git), *settings, *args]
        seconds = _LONG_SECONDS if args[0] in _LONG else _NETWORK_SECONDS
        return _run_over_network(_Program(command, folder, environment, seconds), args, is_stopped)

    def check_out_agent_commit(self, clone: Path, commit: str) -> None:
        with TemporaryDirectory(prefix="nightdokk-git-") as home:
            work_tree = clone.resolve()
            args = ["checkout", "--detach", commit]
            _isolated(self._git, _Place(Path(home), work_tree / ".git", work_tree), args, args)

    @contextmanager
    def agent_clone(self, clone: Path) -> Generator[CloneGit]:
        with TemporaryDirectory(prefix="nightdokk-git-") as directory:
            repository, work_tree = Path(directory), clone.resolve()
            source = _required_entry(work_tree, ".git", Path.is_dir)
            _mirror(source, repository, _read_clone_config(self._git, source, repository))
            yield CloneGit(self._git, work_tree, repository)


class OwnCheckoutGit:
    def __init__(self, git_binary: Path, folder: Path) -> None:
        self._command = [
            str(git_binary),
            "--no-replace-objects",
            "--git-dir=.git",
            "--work-tree=.",
        ]
        self._folder = folder
        inherited = {
            name: value for name, value in os.environ.items() if name not in _CHOOSES_REPOSITORY
        }
        self._environment = inherited | _NEVER_PROMPT | {"GIT_GRAFT_FILE": os.devnull}

    def run(self, args: Sequence[str], index: Path | None = None) -> str:
        chosen = {} if index is None else {"GIT_INDEX_FILE": str(index)}
        environment = self._environment | {"GIT_ALLOW_PROTOCOL": ""} | chosen
        return _run([*self._command, *args], self._folder, environment, args)

    def run_over_network(self, args: Sequence[str], is_stopped: Callable[[], bool]) -> None:
        program = _Program([*self._command, *args], self._folder, self._environment | _NEVER_ASK)
        _run_over_network(program, args, is_stopped)
