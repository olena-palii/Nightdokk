import json
import os
from collections.abc import Callable
from dataclasses import dataclass, field
from threading import Event, Lock
from typing import Any, BinaryIO
from uuid import UUID

from pydantic import TypeAdapter, ValidationError

from nightdokk.executor.errors import failure, refusal, sendable
from nightdokk.executor.fields import PROTOCOL, Message
from nightdokk.executor.messages import (
    MAX_LINE_BYTES,
    METHODS,
    CancelMessage,
    ErrorKind,
    FailureMessage,
    Hello,
    HelloMessage,
    LineMessage,
    LinePiece,
    Method,
    PauseMessage,
    RequestMessage,
    ResultMessage,
    ResumeMessage,
    ToExecutor,
)

type Spawn = Callable[[Callable[[], None]], None]

_PIECE_CHARACTERS = 256 * 1024
_INCOMING: TypeAdapter[ToExecutor] = TypeAdapter(ToExecutor)
KNOWN = {method.name: method for method in METHODS}


class BadMessageError(RuntimeError):
    pass


class ServerGoneError(RuntimeError):
    pass


def _may_send() -> Event:
    event = Event()
    event.set()
    return event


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
            try:
                while rest:
                    rest = rest[os.write(self._descriptor, rest) :]
            except BrokenPipeError as exc:
                raise ServerGoneError from exc


@dataclass
class Call:
    _id: int
    _output: _Output
    _stopped: Event = field(default_factory=Event)
    _cancelled: Event = field(default_factory=Event)
    _flows: Event = field(default_factory=_may_send)
    _stops: list[Callable[[], None]] = field(default_factory=list[Callable[[], None]])
    _lines: int = 0

    @property
    def lines(self) -> int:
        return self._lines

    def is_stopped(self) -> bool:
        return self._stopped.is_set()

    def is_abandoned(self) -> bool:
        return self.is_stopped() and not self._cancelled.is_set()

    def cancel(self) -> None:
        self._cancelled.set()
        self.stop()

    def stop(self) -> None:
        self._stopped.set()
        self._flows.set()
        for stop in tuple(self._stops):
            stop()

    def on_stop(self, stop: Callable[[], None]) -> None:
        self._stops.append(stop)
        if self.is_stopped():
            stop()

    def pause(self) -> None:
        if not self.is_stopped():
            self._flows.clear()

    def resume(self) -> None:
        self._flows.set()

    def send_line(self, text: str) -> None:
        whole = sendable(text)
        for start in range(0, max(len(whole), 1), _PIECE_CHARACTERS):
            end = start + _PIECE_CHARACTERS
            piece = LinePiece(index=self._lines, text=whole[start:end], is_last=end >= len(whole))
            self._flows.wait()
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


def _parse(line: bytes) -> ToExecutor:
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
        self._output.send(HelloMessage(hello=Hello(protocol=PROTOCOL, node=node)))
        try:
            while (line := _read_line(requests)) is not None:
                self._accept(_parse(line))
        finally:
            for call in list(self._calls.values()):
                call.stop()

    def _accept(self, message: ToExecutor) -> None:
        match message:
            case CancelMessage(cancel=number):
                self._tell(number, Call.cancel)
            case PauseMessage(pause=number):
                self._tell(number, Call.pause)
            case ResumeMessage(resume=number):
                self._tell(number, Call.resume)
            case RequestMessage():
                call = self._calls[message.id] = Call(message.id, self._output)
                self._spawn(lambda: self._run(message, call))

    def _tell(self, number: int, change: Callable[[Call], None]) -> None:
        if (call := self._calls.get(number)) is not None:
            change(call)

    def _run(self, request: RequestMessage, call: Call) -> None:
        try:
            self._reply(request, call)
        except ServerGoneError:
            call.stop()
        finally:
            self._calls.pop(request.id, None)

    def _reply(self, request: RequestMessage, call: Call) -> None:
        try:
            self._output.send(self._answer(request, call))
        except ServerGoneError:
            raise
        except Exception as exc:
            self._output.send(FailureMessage(id=request.id, error=failure(exc)))

    def _answer(self, request: RequestMessage, call: Call) -> Message:
        handler = self._handlers.get(request.method)
        if handler is None:
            kind = "not_supported" if request.method in KNOWN else "invalid_request"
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
    return FailureMessage(id=request.id, error=refusal(kind, message))
