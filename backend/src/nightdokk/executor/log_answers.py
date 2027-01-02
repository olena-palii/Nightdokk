from functools import partial
from itertools import islice
from pathlib import Path
from typing import Any

from nightdokk.adapters.podman import LocalPodmanNode
from nightdokk.adapters.podman_commands import LONGEST_PIECE, PodmanCommands, Talk, follow_within
from nightdokk.adapters.podman_live import read_while_running
from nightdokk.adapters.podman_logs import PodmanLogs
from nightdokk.adapters.podman_running import RunningContainers
from nightdokk.executor.channel import Call, Handler, ServerGoneError
from nightdokk.executor.handlers import sending
from nightdokk.executor.messages import LineCount, LogRequest
from nightdokk.executor.podman_failures import asked

_LONGEST_LINE = 80 * 1024 * 1024


def _send_lines(podman: Path, running: RunningContainers, params: LogRequest, call: Call) -> None:
    commands = PodmanCommands(
        follow=partial(follow_within, talk=Talk(on_stop=call.on_stop, longest=_LONGEST_LINE)),
        read=partial(follow_within, talk=Talk(on_stop=call.on_stop, longest=LONGEST_PIECE)),
    )
    live = partial(read_while_running, running=running, longest=_LONGEST_LINE, on_stop=call.on_stop)
    logs = PodmanLogs(str(podman), commands, live, _LONGEST_LINE)
    match params:
        case LogRequest(follow=True, max_bytes=None):
            lines = logs.stream(params.container, params.after)
        case LogRequest(follow=False, max_bytes=int(max_bytes)):
            lines = islice(logs.read_ended(params.container, max_bytes), params.after, None)
        case _:
            raise ValueError("Only the log of an ended container has a limit, and it needs one")
    try:
        for line in lines:
            if call.is_stopped():
                break
            call.send_line(line)
    except Exception:
        if not call.is_stopped():
            raise


def log_handlers(podman: Path, node: LocalPodmanNode) -> tuple[Handler[Any, Any], ...]:
    running = RunningContainers(str(podman))

    def read(params: LogRequest, call: Call) -> LineCount:
        asked(node, lambda: _send_lines(podman, running, params, call), params.container)
        if call.is_abandoned():
            raise ServerGoneError
        return LineCount(lines=call.lines)

    return (sending("container.read_lines", LogRequest, LineCount, read),)
