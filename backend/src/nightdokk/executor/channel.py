import json
import os
from collections.abc import Callable
from dataclasses import dataclass, field
from threading import Event, Lock
from typing import Any, BinaryIO
from uuid import UUID

from pydantic import TypeAdapter, ValidationError

from nightdokk.core.models import DiskFullError
from nightdokk.core.ports import BranchMovedError, NodeTimeoutError, NodeUnavailableError, VcsError
from nightdokk.core.pull_requests import RemoteError
from nightdokk.executor.messages import (
    MAX_LINE_BYTES,
    METHODS,
    CancelMessage,
    ErrorKind,
    Failure,
    FailureMessage,
    Hello,
    HelloMessage,
    LineMessage,
    LinePiece,
    Message,
    Method,
    RequestMessage,
    ResultMessage,
)

type Spawn = Callable[[Callable[[], None]], None]

_PIECE_CHARACTERS = 256 * 1024
_ERROR_CHARACTERS = 16 * 1024
_KINDS: tuple[tuple[type[Exception], ErrorKind], ...] = (
    (NodeTimeoutError, "node_timeout"),
    (NodeUnavailableError, "node_unavailable"),
    (BranchMovedError, "branch_moved"),
    (VcsError, "vcs"),
    (RemoteError, "remote"),
    (DiskFullError, "disk_full"),
)
_INCOMING: TypeAdapter[RequestMessage | CancelMessage] = TypeAdapter(RequestMessage | CancelMessage)
_KNOWN = {method.name: method for method in METHODS}


class BadMessageError(RuntimeError):
    pass


def _sendable(text: str) -> str:
    return text.encode("utf-8", "replace").decode("utf-8")


def _kind(exc: Exception) -> ErrorKind:
    for error, kind in _KINDS:
        if isinstance(exc, error):
            return kind
    return "failed"


def _failure(exc: Exception) -> Failure:
    return Failure(
        kind=_kind(exc),
        message=_sendable(str(exc) or type(exc).__name__)[:_ERROR_CHARACTERS],
        problem=exc.problem if isinstance(exc, RemoteError) else None,
    )


class _Output:
    def __init__(self, descriptor: int) -> None:
        self._descriptor = descriptor
        self._lock = Lock()

    def send(self, message: Message) -> None:
        line = message.model_dump_json().encode()
        if len(line) > MAX_LINE_BYTES:
            raise ValueError(f"The answer is too long: {len(line)} bytes")
        rest = memoryview(line + b"\n")
        with self._lock:
            while rest:
                rest = rest[os.write(self._descriptor, rest) :]


@dataclass
class Call:
    _id: int
    _output: _Output
    _stopped: Event = field(default_factory=Event)
    _lines: int = 0

    @property
    def lines(self) -> int:
        return self._lines

    def is_stopped(self) -> bool:
        return self._stopped.is_set()

    def stop(self) -> None:
        self._stopped.set()

    def send_line(self, text: str) -> None:
        whole = _sendable(text)
        for start in range(0, max(len(whole), 1), _PIECE_CHARACTERS):
            end = start + _PIECE_CHARACTERS
            piece = LinePiece(index=self._lines, text=whole[start:end], is_last=end >= len(whole))
            self._output.send(LineMessage(id=self._id, line=piece))
        self._lines += 1


@dataclass(frozen=True)
class Handler[P: Message, R: Message]:
    method: Method[P, R]
    answer: Callable[[P, Call], R]


def _read_line(requests: BinaryIO) -> bytes | None:
    line = requests.readline(MAX_LINE_BYTES + 1)
    if line.endswith(b"\n"):
        return line
    if len(line) > MAX_LINE_BYTES:
        raise BadMessageError(f"A message is longer than {MAX_LINE_BYTES} bytes")
    return None


def _parse(line: bytes) -> RequestMessage | CancelMessage:
    try:
        return _INCOMING.validate_python(json.loads(line))
    except (ValueError, RecursionError) as exc:
        raise BadMessageError("A message cannot be read") from exc


class Channel:
    def __init__(self, answers: int, handlers: tuple[Handler[Any, Any], ...], spawn: Spawn) -> None:
        self._output = _Output(answers)
        self._handlers = {handler.method.name: handler for handler in handlers}
        self._spawn = spawn
        self._calls: dict[int, Call] = {}

    def serve(self, node: UUID, requests: BinaryIO) -> None:
        self._output.send(HelloMessage(hello=Hello(protocol=1, node=node)))
        try:
            while (line := _read_line(requests)) is not None:
                self._accept(_parse(line))
        finally:
            for call in list(self._calls.values()):
                call.stop()

    def _accept(self, message: RequestMessage | CancelMessage) -> None:
        if isinstance(message, CancelMessage):
            if (call := self._calls.get(message.cancel)) is not None:
                call.stop()
            return
        call = self._calls[message.id] = Call(message.id, self._output)
        self._spawn(lambda: self._run(message, call))

    def _run(self, request: RequestMessage, call: Call) -> None:
        try:
            self._reply(request, call)
        except BrokenPipeError:
            call.stop()
        finally:
            self._calls.pop(request.id, None)

    def _reply(self, request: RequestMessage, call: Call) -> None:
        try:
            self._output.send(self._answer(request, call))
        except BrokenPipeError:
            raise
        except Exception as exc:
            self._output.send(FailureMessage(id=request.id, error=_failure(exc)))

    def _answer(self, request: RequestMessage, call: Call) -> Message:
        handler = self._handlers.get(request.method)
        if handler is None:
            kind = "not_supported" if request.method in _KNOWN else "invalid_request"
            return _refusal(request, kind, f"No answer for the method {request.method}")
        try:
            params = handler.method.params.model_validate_json(json.dumps(request.params))
        except ValidationError as exc:
            return _refusal(request, "invalid_request", _problems(exc))
        result = handler.answer(params, call)
        return ResultMessage(id=request.id, result=result.model_dump(mode="json"))


def _problems(exc: ValidationError) -> str:
    found = exc.errors(include_url=False, include_context=False, include_input=False)
    return "; ".join(f"{'.'.join(map(str, each['loc']))}: {each['msg']}" for each in found)


def _refusal(request: RequestMessage, kind: ErrorKind, message: str) -> FailureMessage:
    text = _sendable(message)[:_ERROR_CHARACTERS]
    return FailureMessage(id=request.id, error=Failure(kind=kind, message=text, problem=None))
