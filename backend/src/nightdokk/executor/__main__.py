import argparse
import os
import signal
import sys
from collections.abc import Callable
from threading import Thread
from types import FrameType
from uuid import UUID

from nightdokk.executor.channel import BadMessageError, Call, Channel, Handler, ServerGoneError
from nightdokk.executor.messages import ECHO, Echo, LineCount


def _echo(params: Echo, call: Call) -> LineCount:
    for _ in range(params.repeat):
        for line in params.lines:
            if call.is_stopped():
                return LineCount(lines=call.lines)
            call.send_line(line)
    return LineCount(lines=call.lines)


def _in_thread(job: Callable[[], None]) -> None:
    Thread(target=job, daemon=True).start()


def _until_stdin_closes(_signal: int, _frame: FrameType | None) -> None:
    pass


def _take_over_streams() -> tuple[int, int]:
    requests, answers = os.dup(0), os.dup(1)
    nothing = os.open(os.devnull, os.O_RDONLY)
    os.dup2(nothing, 0)
    os.close(nothing)
    os.dup2(2, 1)
    return requests, answers


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m nightdokk.executor")
    parser.add_argument("--node", type=UUID, required=True)
    node: UUID = parser.parse_args().node
    for number in (signal.SIGINT, signal.SIGHUP, signal.SIGTERM):
        signal.signal(number, _until_stdin_closes)
    requests, answers = _take_over_streams()
    channel = Channel(answers, (Handler(ECHO, _echo),), _in_thread)
    try:
        with open(requests, "rb") as lines:
            channel.serve(node, lines)
    except ServerGoneError:
        return
    except BadMessageError as exc:
        sys.exit(f"The executor stops: {exc}")


if __name__ == "__main__":
    main()
