import argparse
import os
import shutil
import signal
import sys
from pathlib import Path
from types import FrameType
from typing import Any
from uuid import UUID

from nightdokk.executor.channel import BadMessageError, Call, Channel, Handler, ServerGoneError
from nightdokk.executor.file_answers import file_handlers
from nightdokk.executor.folders import DataFolder, ProjectFolders
from nightdokk.executor.git_answers import GitAnswers
from nightdokk.executor.log_answers import log_handlers
from nightdokk.executor.messages import ECHO, Echo, LineCount
from nightdokk.executor.running_work import RunningWork, lead_own_group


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


def _handlers(data: DataFolder) -> tuple[Handler[Any, Any], ...]:
    git = shutil.which("git")
    if git is None:
        sys.exit("The executor stops: git binary not found on PATH")
    return (
        Handler(ECHO, _echo),
        *GitAnswers(Path(git), data, ProjectFolders(data)).handlers,
        *file_handlers(data),
        *log_handlers(shutil.which("podman")),
    )


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m nightdokk.executor")
    parser.add_argument("--node", type=UUID, required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--finish-seconds", type=float, default=10)
    arguments = parser.parse_args()
    node: UUID = arguments.node
    data = DataFolder(arguments.data.resolve())
    handlers = _handlers(data)
    for number in (signal.SIGINT, signal.SIGHUP, signal.SIGTERM):
        signal.signal(number, _until_stdin_closes)
    requests, answers = _take_over_streams()
    lead_own_group()
    work = RunningWork()
    channel = Channel(answers, handlers, work.begin)
    with data.held(), open(requests, "rb") as lines:
        try:
            channel.serve(node, lines)
        except ServerGoneError:
            return
        except BadMessageError as exc:
            sys.exit(f"The executor stops: {exc}")
        finally:
            work.end(arguments.finish_seconds)


if __name__ == "__main__":
    main()
