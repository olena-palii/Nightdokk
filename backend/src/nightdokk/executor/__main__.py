import argparse
import os
import select
import shutil
import signal
import sys
from functools import partial
from io import BufferedReader
from pathlib import Path
from threading import Event
from types import FrameType
from typing import Any
from uuid import NAMESPACE_URL, UUID, uuid5

from nightdokk.adapters.env import podman_limits
from nightdokk.adapters.github import GitHubCli
from nightdokk.adapters.gitleaks import Gitleaks
from nightdokk.adapters.host import LocalHost
from nightdokk.adapters.podman import LocalPodmanNode, PodmanLimits
from nightdokk.adapters.podman_stats import PodmanContainerLoad
from nightdokk.executor.channel import BadMessageError, Call, Channel, Handler, ServerGoneError
from nightdokk.executor.code_answers import CodeAnswers
from nightdokk.executor.container_answers import ContainerAnswers
from nightdokk.executor.file_answers import file_handlers
from nightdokk.executor.folders import DataFolder, ProjectFolders
from nightdokk.executor.git_answers import GitAnswers
from nightdokk.executor.github_answers import GitHubAnswers
from nightdokk.executor.log_answers import log_handlers
from nightdokk.executor.messages import ECHO, Echo, LineCount
from nightdokk.executor.node_answers import NodeAnswers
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


def _wait_for_server(lines: BufferedReader, seconds: float) -> None:
    if not select.select([lines], [], [], seconds)[0]:
        return
    if lines.peek(1):
        raise BadMessageError("A message came before the greeting")
    raise ServerGoneError


def _podman_limits(min_free_bytes: int) -> PodmanLimits:
    try:
        return podman_limits(min_free_bytes)
    except ValueError as exc:
        sys.exit(f"The executor stops: {exc}")


def _podman_handlers(
    node_id: UUID, data: DataFolder, limits: PodmanLimits
) -> tuple[Handler[Any, Any], ...]:
    podman = Path(shutil.which("podman") or "podman")
    instance = uuid5(NAMESPACE_URL, data.root.as_uri())
    node = LocalPodmanNode(podman, instance, limits=limits)
    load = PodmanContainerLoad(podman, instance, limits)
    containers = ContainerAnswers(node_id, node, load, data)
    return (
        *containers.handlers,
        *log_handlers(podman, node),
        *NodeAnswers(podman, node, data).handlers,
    )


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
        *CodeAnswers(Path(git)).handlers,
        *file_handlers(data),
    )


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m nightdokk.executor")
    parser.add_argument("--node", type=UUID, required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--finish-seconds", type=float, default=10)
    parser.add_argument("--min-free-bytes", type=int, default=PodmanLimits().min_free_bytes)
    parser.add_argument("--gitleaks-installer", type=Path)
    arguments = parser.parse_args()
    node: UUID = arguments.node
    data = DataFolder(arguments.data.resolve())
    limits = _podman_limits(arguments.min_free_bytes)
    installer: Path | None = arguments.gitleaks_installer
    search = Gitleaks(LocalHost().run_until, installer or Path(), data.searches)
    handlers = (*_handlers(data, search), *_podman_handlers(node, data, limits))
    for number in (signal.SIGINT, signal.SIGHUP, signal.SIGTERM):
        signal.signal(number, _until_stdin_closes)
    requests, answers = _take_over_streams()
    lead_own_group()
    work, stopped = RunningWork(), Event()
    channel = Channel(answers, handlers, work.begin)
    with open(requests, "rb") as lines:
        try:
            with data.held(partial(_wait_for_server, lines)):
                if installer is not None:
                    work.begin(lambda: search.run(stopped))
                try:
                    channel.serve(node, lines)
                finally:
                    stopped.set()
                    work.end(arguments.finish_seconds)
        except ServerGoneError:
            return
        except BadMessageError as exc:
            sys.exit(f"The executor stops: {exc}")


if __name__ == "__main__":
    main()
