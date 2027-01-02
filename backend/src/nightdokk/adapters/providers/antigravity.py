import re
from typing import Literal

from pydantic import BaseModel

from nightdokk.adapters.agent_files.antigravity import AGY_SETTINGS_DIR
from nightdokk.adapters.providers import TokenCount
from nightdokk.adapters.providers.antigravity_limits import antigravity_limit_question
from nightdokk.adapters.providers.lines import parse_line, warning_for
from nightdokk.core.connection import ConnectionLostEvent
from nightdokk.core.ports import (
    CompletedEvent,
    ConversationLostEvent,
    ErrorEvent,
    ProviderEvent,
    SessionIdEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
)
from nightdokk.core.provider_limits import LimitQuestion

_SILENT_STEPS = frozenset({"user_input", "agent_response", "system_message", "unknown"})
_NETWORK_ERRORS = (
    "Bad Gateway",
    "EOF",
    "unexpected EOF",
    "TLS handshake timeout",
    "connect: connection refused",
    "connect: network is unreachable",
    "connect: no route to host",
    "i/o timeout",
    "read: connection reset by peer",
    "write: broken pipe",
)
_AGENT_ERROR = "agent executor error: generating and executing: "
_NO_ANSWER = re.compile(
    r'doRequest: error sending request: Post "https://[^"\s]+": '
    r"(?:net/http: |(?:dial|read|write) tcp [0-9a-f.:>\[\]-]+: )?"
    rf"(?:{'|'.join(map(re.escape, _NETWORK_ERRORS))})"
)
_CONVERSATION_LOST = re.compile(r'conversation "[^"]*" not found')
_TOOL_STEPS = frozenset({"tool", "subagent"})


class _Usage(BaseModel):
    input_tokens: TokenCount
    output_tokens: TokenCount
    cache_read_tokens: TokenCount = 0


class _Step(BaseModel):
    step_type: str
    state: Literal["ACTIVE", "DONE", "ERROR"]
    tool_name: str | None = None


class _Result(BaseModel):
    status: Literal["SUCCESS", "ERROR"]
    error: str | None = None
    usage: _Usage | None = None


class _Line(BaseModel):
    event: str
    conversation_id: str | None = None
    step_update: _Step | None = None
    result: _Result | None = None


def _step_events(line: str, step: _Step) -> tuple[ProviderEvent, ...]:
    if step.step_type in _SILENT_STEPS:
        return ()
    if step.step_type not in _TOOL_STEPS or step.tool_name is None:
        return (warning_for(line),)
    if step.state == "ACTIVE":
        return (ToolCallEvent(step.tool_name, running=True),)
    return (ToolResultEvent(1),)


def _error_event(message: str) -> ProviderEvent:
    if _NO_ANSWER.fullmatch(message.removeprefix(_AGENT_ERROR)):
        return ConnectionLostEvent(message)
    if _CONVERSATION_LOST.match(message):
        return ConversationLostEvent(message)
    return ErrorEvent(message)


class AntigravityProvider:
    api_hosts = frozenset(
        {
            "cloudcode-pa.googleapis.com",
            "daily-cloudcode-pa.googleapis.com",
            "oauth2.googleapis.com",
            "www.googleapis.com",
        }
    )
    ai_host = "cloudcode-pa.googleapis.com"

    def __init__(self, binary: str, *, model: str | None = None) -> None:
        self._binary = binary
        self._model = model

    def build_command(
        self, prompt: str, resume_session_id: str | None, mode: str
    ) -> tuple[str, ...]:
        if mode != "autonomous":
            raise ValueError(f"Unsupported Antigravity mode: {mode}")
        resume = ("--resume", resume_session_id) if resume_session_id is not None else ()
        model = ("--model", self._model) if self._model is not None else ()
        return (
            self._binary,
            "--dangerously-skip-permissions",
            "--add-dir",
            AGY_SETTINGS_DIR,
            "--output-format",
            "stream-json",
            *model,
            *resume,
            f"--print={prompt}",
        )

    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]:
        return parse_line(line, _Line, self._events)

    def _events(self, line: str, event: _Line) -> tuple[ProviderEvent, ...]:
        match event:
            case _Line(event="init", conversation_id=str(conversation_id)):
                return (SessionIdEvent(conversation_id),)
            case _Line(event="step_update", step_update=_Step() as step):
                return _step_events(line, step)
            case _Line(event="result", result=_Result() as result):
                return self._result_events(result)
            case _:
                return (warning_for(line),)

    def _result_events(self, result: _Result) -> tuple[ProviderEvent, ...]:
        usage = (
            (
                TokenUsageEvent(
                    self._model,
                    TokenCounts(
                        result.usage.input_tokens,
                        result.usage.output_tokens,
                        result.usage.cache_read_tokens,
                    ),
                ),
            )
            if result.usage is not None
            else ()
        )
        if result.status == "ERROR":
            return (*usage, _error_event(result.error or "Antigravity reported an error"))
        return (*usage, CompletedEvent())

    def limit_question(self) -> LimitQuestion:
        return antigravity_limit_question(self._binary)
