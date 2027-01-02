from functools import partial
from itertools import islice
from typing import Any

from nightdokk.adapters.podman_commands import (
    LONGEST_PIECE,
    Following,
    PodmanCommands,
    end_program,
    follow_within,
)
from nightdokk.adapters.podman_logs import PodmanLogs
from nightdokk.core.ports import NodeUnavailableError
from nightdokk.executor.channel import Call, Handler, ServerGoneError
from nightdokk.executor.handlers import sending
from nightdokk.executor.messages import LineCount, LogRequest

_LONGEST_LINE = 80 * 1024 * 1024


def _ending_with(call: Call, longest: int) -> Following:
    return Following(
        longest=longest,
        note_start=lambda process: call.on_stop(partial(end_program, process)),
    )


def _read_lines(podman: str, params: LogRequest, call: Call) -> LineCount:
    commands = PodmanCommands(
        follow=partial(follow_within, how=_ending_with(call, _LONGEST_LINE)),
        read=partial(follow_within, how=_ending_with(call, LONGEST_PIECE)),
    )
    logs = PodmanLogs(podman, commands)
    match params:
        case LogRequest(follow=True, max_bytes=None):
            lines = logs.stream(params.container)
        case LogRequest(follow=False, max_bytes=int(max_bytes)):
            lines = logs.read_ended(params.container, max_bytes)
        case _:
            raise ValueError("Only the log of an ended container has a limit, and it needs one")
    try:
        for line in islice(lines, params.after, None):
            if call.is_stopped():
                break
            call.send_line(line)
    except Exception:
        if not call.is_stopped():
            raise
    if call.is_abandoned():
        raise ServerGoneError
    return LineCount(lines=call.lines)


def log_handlers(podman: str | None) -> tuple[Handler[Any, Any], ...]:
    def read(params: LogRequest, call: Call) -> LineCount:
        if podman is None:
            raise NodeUnavailableError
        return _read_lines(podman, params, call)

    return (sending("container.read_lines", LogRequest, LineCount, read),)
