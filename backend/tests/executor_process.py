import json
import os
import subprocess
import sys
from collections.abc import Callable, Generator, Mapping
from contextlib import contextmanager, suppress
from pathlib import Path
from queue import Queue
from threading import Lock, Thread
from types import MappingProxyType
from typing import Any
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from nightdokk.core.models import DiskFullError, WorktreeInfo, WorktreeStatus
from nightdokk.core.ports import (
    AddedText,
    BranchAdditions,
    BranchMovedError,
    FetchedBranch,
    NodeUnavailableError,
    VcsError,
)
from nightdokk.executor.errors import NoSuchContainerError

_NODE = UUID("3f2b8c1e-6a4d-4e0b-9a57-1c2d3e4f5a6b")
_ERRORS: dict[str, Callable[[str], Exception]] = {
    "branch_moved": BranchMovedError,
    "vcs": VcsError,
    "disk_full": DiskFullError,
    "no_such_container": NoSuchContainerError,
    "node_unavailable": lambda _: NodeUnavailableError(),
}


class ExecutorGoneError(Exception):
    pass


def workspace_in(tmp_path: Path) -> Path:
    return tmp_path / "data" / "sessions" / str(uuid4()) / "workspace"


class _Running:
    def __init__(self, command: list[str], environment: Mapping[str, str]) -> None:
        self._process = subprocess.Popen(
            command,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            env={**os.environ, **environment},
        )
        self._answers: dict[int, Queue[dict[str, Any] | None]] = {}
        self._lock = Lock()
        self._is_gone = self._read_line() is None
        self._reader = Thread(target=self._read, daemon=True)
        self._reader.start()

    def _read_line(self) -> dict[str, Any] | None:
        assert self._process.stdout is not None
        line = self._process.stdout.readline()
        return json.loads(line) if line.endswith("\n") else None

    def _read(self) -> None:
        while (message := self._read_line()) is not None:
            self._answers[message["id"]].put(message)
        with self._lock:
            self._is_gone = True
            for answers in self._answers.values():
                answers.put(None)

    def send(self, method: str, params: dict[str, object]) -> Queue[dict[str, Any] | None]:
        assert self._process.stdin is not None
        answers = Queue[dict[str, Any] | None]()
        with self._lock:
            if self._is_gone:
                raise ExecutorGoneError
            number = len(self._answers) + 1
            self._answers[number] = answers
            request = {"id": number, "method": method, "params": params}
            self._process.stdin.write(json.dumps(request) + "\n")
            self._process.stdin.flush()
        return answers

    def end(self) -> None:
        assert self._process.stdin is not None and self._process.stdout is not None
        with suppress(BrokenPipeError):
            self._process.stdin.close()
        self._process.wait()
        self._reader.join()
        self._process.stdout.close()


class ExecutorProcess:
    def __init__(
        self,
        data: Path,
        *options: str,
        node: UUID = _NODE,
        environment: Mapping[str, str] = MappingProxyType({}),
    ) -> None:
        self.data = data
        self._command = [
            *(sys.executable, "-m", "nightdokk.executor"),
            *("--node", str(node), "--data", str(data), *options),
        ]
        self._environment = environment
        self._running: _Running | None = None

    def ask(self, method: str, **params: object) -> tuple[dict[str, Any], list[str]]:
        if self._running is None:
            self._running = _Running(self._command, self._environment)
        try:
            return self._answer(self._running.send(method, params))
        except ExecutorGoneError:
            self.end()
            raise

    def _answer(self, answers: Queue[dict[str, Any] | None]) -> tuple[dict[str, Any], list[str]]:
        lines = [""]
        while (message := answers.get()) is not None:
            if "line" in message:
                lines[-1] += message["line"]["text"]
                if message["line"]["is_last"]:
                    lines.append("")
                continue
            if "error" in message:
                error = message["error"]
                raise _ERRORS.get(error["kind"], RuntimeError)(error["message"])
            return message["result"], lines[:-1]
        raise ExecutorGoneError

    def end(self) -> None:
        if self._running is not None:
            self._running.end()
            self._running = None


@contextmanager
def running_executor(data: Path) -> Generator[ExecutorProcess]:
    executor = ExecutorProcess(data)
    try:
        yield executor
    finally:
        executor.end()


class VcsThroughExecutor:
    def __init__(self, executor: ExecutorProcess) -> None:
        self._executor = executor

    def _ask(self, method: str, **params: object) -> dict[str, Any]:
        return self._executor.ask(method, **params)[0]

    def _project(self, folder: Path, worktrees: Path | None = None) -> str:
        project = str(uuid5(NAMESPACE_URL, str(folder)))
        root = None if worktrees is None else str(worktrees)
        self._ask("project.set_folder", project=project, folder=str(folder), worktrees=root)
        return project

    def _owner(self, folder: Path) -> dict[str, str]:
        return {"id": self._project(folder), "folder": "owner"}

    def _session(self, workspace: Path) -> dict[str, str]:
        session, name = workspace.relative_to(self._executor.data / "sessions").parts
        assert name == "workspace"
        return {"kind": "session", "id": session}

    def list_worktrees(self, repo_path: Path, worktrees_root: Path | None) -> list[WorktreeInfo]:
        project = self._project(repo_path, worktrees_root)
        found = self._ask("git.list_worktrees", project=project)["worktrees"]
        return [
            WorktreeInfo(path=Path(tree["path"]), branch=tree["branch"], head_sha=tree["head"])
            for tree in found
        ]

    def worktree_statuses(
        self, repo_path: Path, worktrees_root: Path | None
    ) -> list[WorktreeStatus]:
        project = self._project(repo_path, worktrees_root)
        found = self._ask("git.worktree_statuses", project=project)["worktrees"]
        return [
            WorktreeStatus(
                path=Path(tree["path"]),
                branch=tree["branch"],
                head_sha=tree["head"],
                is_dirty=tree["is_dirty"],
            )
            for tree in found
        ]

    def create_isolated_clone(self, source_path: Path, branch_name: str, target_dir: Path) -> None:
        self._ask(
            "git.create_clone",
            project=self._owner(source_path),
            worktree=None,
            branch=branch_name,
            workspace=self._session(target_dir),
        )

    def clone_commit(self, source_path: Path, commit: str, target_dir: Path) -> None:
        project, workspace = self._owner(source_path), self._session(target_dir)
        self._ask("git.clone_commit", project=project, commit=commit, workspace=workspace)

    def fetch_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str, checked: str | None = None
    ) -> FetchedBranch:
        found = self._ask(
            "git.fetch_branch",
            project=self._owner(target_repo),
            workspace=self._session(source_clone),
            branch=branch_name,
            checked=checked,
        )
        return FetchedBranch(found["changed"], found["head"])

    def added_by_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str
    ) -> BranchAdditions:
        found, lines = self._executor.ask(
            "git.added_by_branch",
            project=self._owner(target_repo),
            workspace=self._session(source_clone),
            branch=branch_name,
        )
        return BranchAdditions(
            found["head"], tuple(AddedText(**json.loads(line)) for line in lines)
        )

    def has_uncommitted_changes(self, clone: Path) -> bool:
        place = self._session(clone)
        return self._ask("workspace.has_uncommitted_changes", workspace=place)["found"]

    def has_workspace(self, workspace: Path) -> bool:
        return self._ask("workspace.look", workspace=self._session(workspace))["exists"]

    def remove_workspace(self, workspace_dir: Path) -> None:
        self._ask("workspace.remove", workspace=self._session(workspace_dir))

    def remote_url(self, repo_path: Path) -> str | None:
        return self._ask("git.remote_url", project=self._owner(repo_path))["url"]

    def manifest_names(self, repo_path: Path) -> frozenset[str]:
        return frozenset(self._ask("git.manifest_names", project=self._owner(repo_path))["names"])

    def is_folder(self, path: Path) -> bool:
        return self._ask("folder.look", path=str(path))["exists"]

    def can_read_folder(self, path: Path) -> bool:
        return self._ask("folder.look", path=str(path))["readable"]
