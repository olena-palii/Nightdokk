import re
from pathlib import Path

from pydantic import BaseModel

from nightdokk.adapters.providers import TokenCount
from nightdokk.adapters.providers.codex_limits import codex_limit_question
from nightdokk.adapters.providers.lines import parse_line, warning_for
from nightdokk.core.connection import ReconnectingEvent
from nightdokk.core.ports import (
    CompletedEvent,
    ConversationLostEvent,
    ErrorEvent,
    LockedPath,
    ProviderEvent,
    RateLimitEvent,
    SessionIdEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
)
from nightdokk.core.provider_limits import LimitQuestion

_STDIN_NOTICE = "Reading additional input from stdin..."
_CONVERSATION_LOST = re.compile(r"no rollout found for (?:thread|conversation) id ")
_RECONNECTING = "Reconnecting... "
_USED_UP = (
    "You\N{RIGHT SINGLE QUOTATION MARK}ve hit your usage limit",
    "You've hit your usage limit",
)
_OVERLOADED = (
    "Selected model is at capacity",
    "exceeded retry limit, last status: 429",
)
_ITEM_EVENTS = ("item.started", "item.updated", "item.completed")
_TOOL_ITEMS = frozenset({"command_execution", "mcp_tool_call", "file_change", "web_search"})
_ITEMS = _TOOL_ITEMS | {"agent_message", "reasoning", "collab_tool_call", "todo_list"}


class _Usage(BaseModel):
    input_tokens: TokenCount
    output_tokens: TokenCount
    cached_input_tokens: TokenCount
    cache_write_input_tokens: TokenCount = 0


class _Item(BaseModel):
    type: str


class _Failure(BaseModel):
    message: str


class _Line(BaseModel):
    type: str
    thread_id: str | None = None
    item: _Item | None = None
    usage: _Usage | None = None
    error: _Failure | None = None
    message: str | None = None


def _error_event(message: str) -> ProviderEvent:
    if message.startswith(_USED_UP):
        return RateLimitEvent(None)
    if message.startswith(_OVERLOADED):
        return RateLimitEvent(None, overloaded=True)
    lost = _CONVERSATION_LOST.search(message)
    return ConversationLostEvent(message) if lost else ErrorEvent(message)


def _error_events(line: str, message: str) -> tuple[ProviderEvent, ...]:
    if message.startswith(_RECONNECTING):
        return (warning_for(line, "reconnecting"), ReconnectingEvent(message))
    return (_error_event(message),)


class CodexProvider:
    api_hosts = frozenset({"chatgpt.com", "auth.openai.com", "api.openai.com"})
    ai_host = "chatgpt.com"

    def __init__(self, binary: str, *, model: str | None = None) -> None:
        self._binary = binary
        self._model = model

    def build_command(
        self, prompt: str, resume_session_id: str | None, mode: str
    ) -> tuple[str, ...]:
        if mode != "autonomous":
            raise ValueError(f"Unsupported Codex mode: {mode}")
        model = ("--model", self._model) if self._model is not None else ()
        options = (
            "--json",
            "--dangerously-bypass-approvals-and-sandbox",
            "--config",
            'web_search="disabled"',
            *model,
        )
        if resume_session_id is not None:
            return self._binary, "exec", "resume", *options, "--", resume_session_id, prompt
        return self._binary, "exec", *options, "--", prompt

    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]:
        if line.strip() == _STDIN_NOTICE:
            return ()
        if not line.lstrip().startswith("{") and _CONVERSATION_LOST.search(line):
            return (ConversationLostEvent(line.strip()),)
        return parse_line(line, _Line, self._events)

    def _events(self, line: str, event: _Line) -> tuple[ProviderEvent, ...]:
        match event:
            case _Line(type="thread.started", thread_id=str(thread_id)):
                return (SessionIdEvent(thread_id),)
            case _Line(type="turn.started"):
                return ()
            case _Line(type=kind, item=_Item(type="error")) if kind in _ITEM_EVENTS:
                return (warning_for(line),)
            case _Line(type=kind, item=_Item(type=item_type)) if (
                kind in _ITEM_EVENTS and item_type in _ITEMS
            ):
                if item_type not in _TOOL_ITEMS:
                    return ()
                if kind == "item.started":
                    return (ToolCallEvent(item_type, running=True),)
                return (ToolResultEvent(1),) if kind == "item.completed" else ()
            case _Line(type="turn.completed", usage=_Usage() as usage):
                counts = TokenCounts(
                    usage.input_tokens,
                    usage.output_tokens,
                    usage.cached_input_tokens,
                    usage.cache_write_input_tokens,
                )
                return (TokenUsageEvent(self._model, counts), CompletedEvent())
            case _Line(type="turn.failed", error=_Failure(message=message)):
                return (_error_event(message),)
            case _Line(type="error", message=str(message)):
                return _error_events(line, message)
            case _:
                return (warning_for(line),)

    def locked_paths(self) -> tuple[LockedPath, ...]:
        return ()

    def workspace_problem(self, workspace: Path) -> str | None:
        return None

    def limit_question(self) -> LimitQuestion:
        return codex_limit_question(self._binary)
