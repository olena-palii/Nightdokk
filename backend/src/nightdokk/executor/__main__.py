import argparse
import os
import shutil
import signal
import sys
from pathlib import Path
from threading import Event
from types import FrameType
from typing import Any
from uuid import UUID

from nightdokk.adapters.github import GitHubCli
from nightdokk.adapters.gitleaks import Gitleaks
from nightdokk.adapters.host import LocalHost
from nightdokk.executor.channel import BadMessageError, Call, Channel, Handler, ServerGoneError
from nightdokk.executor.file_answers import file_handlers
from nightdokk.executor.folders import DataFolder, ProjectFolders
from nightdokk.executor.git_answers import GitAnswers
from nightdokk.executor.github_answers import GitHubAnswers
from nightdokk.executor.messages import ECHO, Echo, LineCount
from nightdokk.executor.remote_git_answers import RemoteGitAnswers
from nightdokk.executor.running_work import RunningWork, lead_own_group
from nightdokk.executor.secret_answers import SecretAnswers


def _echo(params: Echo, call: Call) -> LineCount:
    for _ in range(params.repeat):
        for line in params.lines:
            if call.is_stopped():
                return LineCount(lines=call.lines)
            call.send_line(line)
    return LineCount(lines=call.lines)


def _until_stdin_closes(_signal: int, _frame: FrameType | None) -> None:
    pass


def _take_over_streams() -> tuple[int, int]:
    requests, answers = os.dup(0), os.dup(1)
    nothing = os.open(os.devnull, os.O_RDONLY)
    os.dup2(nothing, 0)
    os.close(nothing)
    os.dup2(2, 1)
    return requests, answers


def _handlers(data: DataFolder, search: Gitleaks) -> tuple[Handler[Any, Any], ...]:
    git = shutil.which("git")
    if git is None:
        sys.exit("The executor stops: git binary not found on PATH")
    projects = ProjectFolders(data)
    return (
        Handler(ECHO, _echo),
        *GitAnswers(Path(git), data, projects).handlers,
        *RemoteGitAnswers(Path(git), data, projects).handlers,
        *SecretAnswers(Path(git), search, data, projects).handlers,
        *GitHubAnswers(GitHubCli(LocalHost().run_until)).handlers,
        *file_handlers(data),
    )


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m nightdokk.executor")
    parser.add_argument("--node", type=UUID, required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--finish-seconds", type=float, default=10)
    parser.add_argument("--gitleaks-installer", type=Path)
    arguments = parser.parse_args()
    node: UUID = arguments.node
    data = DataFolder(arguments.data.resolve())
    installer: Path | None = arguments.gitleaks_installer
    search = Gitleaks(LocalHost().run_until, installer or Path())
    handlers = _handlers(data, search)
    for number in (signal.SIGINT, signal.SIGHUP, signal.SIGTERM):
        signal.signal(number, _until_stdin_closes)
    requests, answers = _take_over_streams()
    lead_own_group()
    work, stopped = RunningWork(), Event()
    channel = Channel(answers, handlers, work.begin)
    with data.held(), open(requests, "rb") as lines:
        if installer is not None:
            work.begin(lambda: search.run(stopped))
        try:
            channel.serve(node, lines)
        except ServerGoneError:
            return
        except BadMessageError as exc:
            sys.exit(f"The executor stops: {exc}")
        finally:
            stopped.set()
            work.end(arguments.finish_seconds)


if __name__ == "__main__":
    main()
