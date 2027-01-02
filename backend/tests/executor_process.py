import json
import os
import subprocess
import sys
from collections.abc import Callable, Generator, Iterable, Mapping
from contextlib import contextmanager, suppress
from datetime import datetime
from pathlib import Path
from queue import Queue
from shutil import rmtree
from threading import Lock, Thread
from types import MappingProxyType
from typing import Any
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

import pytest

from nightdokk.adapters.host import Completed
from nightdokk.core.models import DiskFullError, WorktreeInfo, WorktreeStatus
from nightdokk.core.ports import (
    AddedText,
    BranchAdditions,
    BranchMovedError,
    FetchedBranch,
    NodeUnavailableError,
    VcsError,
)
from nightdokk.core.pull_request_checks import (
    CheckOutcome,
    CheckResult,
    PullRequestReading,
    PullRequestState,
)
from nightdokk.core.pull_requests import (
    BaseCopy,
    BranchPush,
    GitHubRepository,
    IsStopped,
    NewPullRequest,
    ProjectCopy,
    PullRequest,
    RemoteError,
    RemoteProblem,
)
from nightdokk.core.request_comments import Conversation, NewAnswer, Said
from nightdokk.core.secret_search import FoundSecret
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


class OtherFailureError(RuntimeError):
    def __init__(self, kind: str, message: str) -> None:
        super().__init__(message)
        self.kind = kind


def workspace_in(tmp_path: Path) -> Path:
    return tmp_path / "data" / "sessions" / str(uuid4()) / "workspace"


def _error(said: dict[str, Any]) -> Exception:
    if said["kind"] == "remote":
        return RemoteError(RemoteProblem(said["problem"]), said["message"])
    if said["kind"] in _ERRORS:
        return _ERRORS[said["kind"]](said["message"])
    return OtherFailureError(said["kind"], said["message"])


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
                raise _error(message["error"])
            return message["result"], lines[:-1]
        raise ExecutorGoneError

    def end(self) -> None:
        if self._running is not None:
            self._running.end()
            self._running = None


@contextmanager
def running_executor(data: Path, *options: str) -> Generator[ExecutorProcess]:
    executor = ExecutorProcess(data, *options)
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
        project = _named(folder)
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


def _named(folder: Path) -> str:
    return str(uuid5(NAMESPACE_URL, str(folder)))


class PushThroughExecutor:
    def __init__(self, executor: ExecutorProcess) -> None:
        self._executor = executor

    def _place(self, folder: Path) -> dict[str, str]:
        if folder.parent == self._executor.data / "projects":
            return {"id": folder.name, "folder": "copy"}
        project = _named(folder)
        self._executor.ask(
            "project.set_folder", project=project, folder=str(folder), worktrees=None
        )
        return {"id": project, "folder": "owner"}

    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool:
        assert not is_stopped()
        place = self._place(push.folder)
        order = {"project": place, "url": push.url, "branch": push.branch, "commit": push.commit}
        return self._executor.ask("git.push", **order)[0]["pushed"]

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        place = self._place(folder)
        return self._executor.ask("git.new_subjects", project=place, commit=commit)[0]["subjects"]

    def has_work(self, folder: Path, commit: str, base: str) -> bool:
        question = {"project": self._place(folder), "commit": commit, "base": base}
        return self._executor.ask("git.has_work", **question)[0]["has_work"]


class CopiesThroughExecutor:
    def __init__(self, executor: ExecutorProcess) -> None:
        self._executor = executor

    def _project(self, folder: Path) -> str:
        assert folder.parent == self._executor.data / "projects"
        return folder.name

    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
        assert not is_stopped()
        project = self._project(copy.folder)
        self._executor.ask("git.refresh_copy", project=project, url=copy.url, base=copy.base)

    def newest_base(self, copy: BaseCopy, target: Path) -> bool:
        session = target.parent
        assert session.parent == self._executor.data / "artifacts"
        order = {"base": copy.base, "known": copy.known, "session": session.name}
        project = self._project(copy.folder)
        said, _ = self._executor.ask(
            "git.write_newest_base", project=project, name=target.name, **order
        )
        return said["made"]


class GhProgram:
    def __init__(self, folder: Path) -> None:
        self.programs, self._answers = folder / "bin", folder / "answers"
        self.programs.mkdir()
        program = self.programs / "gh"
        program.write_text(
            f"""#!/bin/sh
cd '{self._answers}' || exit 1
read -r number < next
echo $((number + 1)) > next
printf '%s\\0' gh "$@" > "$number.command"
cat "$number.out"
cat "$number.err" >&2
read -r code < "$number.code"
exit "$code"
""",
            encoding="utf-8",
        )
        program.chmod(0o755)

    def will_say(self, answers: Iterable[Completed]) -> None:
        rmtree(self._answers, ignore_errors=True)
        self._answers.mkdir()
        (self._answers / "next").write_text("0\n", encoding="utf-8")
        for number, answer in enumerate(answers):
            for name, text in (("out", answer.stdout), ("err", answer.stderr)):
                (self._answers / f"{number}.{name}").write_bytes(text.encode())
            code = self._answers / f"{number}.code"
            code.write_text(f"{answer.exit_code}\n", encoding="utf-8")

    def commands(self) -> list[tuple[str, ...]]:
        number = int((self._answers / "next").read_text(encoding="utf-8"))
        said = [(self._answers / f"{each}.command").read_text("utf-8") for each in range(number)]
        return [tuple(command.split("\0")[:-1]) for command in said]


@contextmanager
def running_executor_with_gh(folder: Path) -> Generator[tuple[ExecutorProcess, GhProgram]]:
    gh = GhProgram(folder)
    with running_executor(folder / "data") as executor:
        with pytest.MonkeyPatch.context() as patch:
            patch.setenv("PATH", str(gh.programs), prepend=os.pathsep)
            executor.ask("executor.echo", lines=[], repeat=0)
        yield executor, gh


class GitHubThroughExecutor:
    def __init__(self, executor: ExecutorProcess) -> None:
        self._executor = executor

    def _ask(
        self, method: str, repository: GitHubRepository, is_stopped: IsStopped, **params: object
    ) -> tuple[dict[str, Any], list[str]]:
        assert not is_stopped()
        place = {"owner": repository.owner, "name": repository.name}
        return self._executor.ask(f"github.{method}", repository=place, **params)

    def read(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequestReading:
        said, _ = self._ask("read_pull_request", repository, is_stopped, number=number)
        checks = tuple(
            CheckResult(outcome=CheckOutcome(check.pop("outcome")), **check)
            for check in said.pop("checks")
        )
        state = PullRequestState(said.pop("state"))
        required = frozenset(said.pop("required"))
        return PullRequestReading(**said, state=state, required=required, checks=checks)

    def find(
        self, repository: GitHubRepository, branch: str, is_stopped: IsStopped
    ) -> PullRequest | None:
        said, _ = self._ask("find_pull_request", repository, is_stopped, branch=branch)
        return None if said["pull_request"] is None else _pull_request(said["pull_request"])

    def open(
        self, repository: GitHubRepository, new: NewPullRequest, is_stopped: IsStopped
    ) -> PullRequest:
        texts = {"branch": new.branch, "base": new.base, "title": new.title, "body": new.body}
        return _pull_request(self._ask("open_pull_request", repository, is_stopped, **texts)[0])

    def close(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        said, _ = self._ask("close_pull_request", repository, is_stopped, number=number)
        return _pull_request(said)

    def reopen(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> PullRequest:
        said, _ = self._ask("reopen_pull_request", repository, is_stopped, number=number)
        return _pull_request(said)

    def merge(
        self,
        repository: GitHubRepository,
        number: int,
        commit_and_title: tuple[str, str],
        is_stopped: IsStopped,
    ) -> str:
        commit, title = commit_and_title
        order = {"number": number, "commit": commit, "title": title}
        return self._ask("merge_pull_request", repository, is_stopped, **order)[0]["commit"]

    def rerun(self, repository: GitHubRepository, commit: str, is_stopped: IsStopped) -> bool:
        return self._ask("rerun_checks", repository, is_stopped, commit=commit)[0]["started"]

    def log(self, repository: GitHubRepository, url: str, is_stopped: IsStopped) -> str:
        said, lines = self._ask("read_check_log", repository, is_stopped, url=url)
        assert said["lines"] == len(lines)
        return "\n".join(lines)

    def comments(
        self, repository: GitHubRepository, number: int, is_stopped: IsStopped
    ) -> tuple[Conversation, ...]:
        said, lines = self._ask("read_comments", repository, is_stopped, number=number)
        assert said["lines"] == len(lines)
        return tuple(_conversation(json.loads(line)) for line in lines)

    def answer(
        self, repository: GitHubRepository, number: int, new: NewAnswer, is_stopped: IsStopped
    ) -> None:
        given = {"comment": new.comment, "thread": new.thread, "url": new.url, "text": new.text}
        self._ask("answer_comment", repository, is_stopped, number=number, **given)

    def set_resolved(self, thread: str, resolved: bool, is_stopped: IsStopped) -> None:
        assert not is_stopped()
        self._executor.ask("github.set_resolved", thread=thread, resolved=resolved)


def _pull_request(said: dict[str, Any]) -> PullRequest:
    return PullRequest(said["number"], said["url"], PullRequestState(said["state"]))


def _conversation(line: dict[str, Any]) -> Conversation:
    said = tuple(
        Said(at=datetime.fromisoformat(each.pop("at")), **each) for each in line.pop("said")
    )
    return Conversation(said=said, **line)


class SecretsThroughExecutor:
    def __init__(self, executor: ExecutorProcess) -> None:
        self._executor = executor

    def is_ready(self) -> bool:
        return self._executor.ask("secrets.check")[0]["available"]

    def find(self, texts: Iterable[AddedText]) -> list[FoundSecret]:
        while not self.is_ready():
            pass
        given = [{"where": each.where, "text": each.text, "path": each.path} for each in texts]
        found = self._executor.ask("secrets.find_in_texts", texts=given)[0]["secrets"]
        return [FoundSecret(**secret) for secret in found]
