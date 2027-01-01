from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ValidationError

from nightdokk.adapters.providers import TokenCount
from nightdokk.adapters.providers.claude_limits import claude_limit_question
from nightdokk.adapters.providers.lines import parse_line, tag, warning_for
from nightdokk.core.connection import ConnectionLostEvent
from nightdokk.core.models import LimitWindowKind, StopKind
from nightdokk.core.ports import (
    CompletedEvent,
    ConversationLostEvent,
    ErrorEvent,
    LockedPath,
    ProviderEvent,
    RateLimitEvent,
    RetryEvent,
    SessionIdEvent,
    StopEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
    WaitingInputEvent,
)
from nightdokk.core.provider_limits import LimitQuestion

_SYSTEM_NOTICES = frozenset(
    {
        "api_retry",
        "background_tasks_changed",
        "commands_changed",
        "compact_boundary",
        "control_request_progress",
        "files_persisted",
        "hook_progress",
        "hook_response",
        "hook_started",
        "informational",
        "model_refusal_fallback",
        "plugin_install",
        "session_state_changed",
        "session_writes_lost",
        "status",
        "task_notification",
        "task_progress",
        "task_started",
        "task_updated",
        "thinking_tokens",
        "worker_shutting_down",
    }
)
_TROUBLE_NOTICES = frozenset({"model_refusal_no_fallback", "permission_denied"})
_NOTICES = frozenset(
    {
        "auth_status",
        "conversation_reset",
        "prompt_suggestion",
        "tool_progress",
        "tool_use_summary",
    }
)
_SIGNED_OUT = ("Failed to authenticate", "Not logged in")
_OVERLOADED = (429, 529)
_OVERLOADED_MESSAGE = "529 Overloaded"
_NO_CONNECTION = "connection_failed"
_CONVERSATION_GONE = "resume_target_not_found"
_GONE_MESSAGE = (
    "Claude could not find the conversation of this session, so the session cannot continue. "
    "The agent's files and commits are still in the session's folder. "
    "Start a new session and tell it what is left to do."
)
_FINISHED = (None, "completed", "stop_hook_prevented")
_WEB_TOOLS = ("WebFetch", "WebSearch")
_TOOLS_THAT_OUTLIVE_THE_ANSWER = ("Monitor", "ScheduleWakeup", "CronCreate", "Workflow")
_SILENT_BLOCKS = frozenset(
    {"text", "thinking", "redacted_thinking", "server_tool_use", "web_search_tool_result"}
)


class _ModelUsage(BaseModel):
    canonicalModel: str | None = None
    inputTokens: TokenCount
    outputTokens: TokenCount
    cacheReadInputTokens: TokenCount
    cacheCreationInputTokens: TokenCount


class _Question(BaseModel):
    question: str


class _QuestionInput(BaseModel):
    questions: list[_Question]


class _Block(BaseModel):
    type: str
    name: str | None = None
    input: object = None


class _Message(BaseModel):
    content: list[_Block] | str


_WINDOWS: dict[str | None, LimitWindowKind] = {"five_hour": "5h", "seven_day": "7d"}


class _RateLimitInfo(BaseModel):
    status: Literal["allowed", "allowed_warning", "rejected"]
    resetsAt: int | None = None
    rateLimitType: str | None = None


class _Line(BaseModel):
    type: str
    subtype: str | None = None
    session_id: str | None = None
    message: _Message | str | None = None
    modelUsage: dict[str, _ModelUsage] | None = None
    is_error: bool | None = None
    errors: list[str] | None = None
    result: str | None = None
    api_error_status: int | None = None
    api_error: str | None = None
    stop_reason: str | None = None
    terminal_reason: str | None = None
    num_turns: int | None = None
    startup_failure_reason: str | None = None
    rate_limit_info: _RateLimitInfo | None = None


def _question_event(block: _Block) -> WaitingInputEvent | None:
    try:
        questions = _QuestionInput.model_validate(block.input, strict=True).questions
    except ValidationError:
        return None
    if not questions:
        return None
    return WaitingInputEvent("\n".join(q.question for q in questions))


def _block_event(line: str, block: _Block) -> ProviderEvent | None:
    if block.type in _SILENT_BLOCKS:
        return None
    if block.type != "tool_use" or block.name is None:
        return warning_for(line, f"content/{tag(block.type) or 'other'}")
    if block.name == "AskUserQuestion":
        return _question_event(block) or warning_for(line, "content AskUserQuestion")
    return ToolCallEvent(block.name, running=True)


def _message_events(line: str, message: _Message) -> tuple[ProviderEvent, ...]:
    if isinstance(message.content, str):
        return (warning_for(line, "with text content"),)
    events = (_block_event(line, block) for block in message.content)
    return tuple(event for event in events if event is not None)


def _limit_events(line: str, info: _RateLimitInfo) -> tuple[ProviderEvent, ...]:
    if info.status != "rejected":
        return ()
    if info.resetsAt is None:
        return (warning_for(line, "without resetsAt"),)
    try:
        resets_at = datetime.fromtimestamp(info.resetsAt, UTC)
    except (OverflowError, OSError, ValueError):
        return (warning_for(line, "with an impossible resetsAt"),)
    return (RateLimitEvent(resets_at, _WINDOWS.get(info.rateLimitType)),)


def _results_closed(message: _Message | str | None) -> tuple[ProviderEvent, ...]:
    if not isinstance(message, _Message) or isinstance(message.content, str):
        return ()
    closed = sum(block.type == "tool_result" for block in message.content)
    return (ToolResultEvent(closed),) if closed else ()


def _is_overload(status: int | None, text: str) -> bool:
    return status in _OVERLOADED or (status is None and _OVERLOADED_MESSAGE in text)


def _error_event(result: _Line) -> ProviderEvent:
    if result.startup_failure_reason == _CONVERSATION_GONE:
        return ConversationLostEvent(_GONE_MESSAGE)
    message = "\n".join(result.errors or ()) or result.result or result.subtype
    if result.subtype == "error_max_budget_usd":
        return StopEvent(StopKind.COST_LIMIT, message or "Claude reached its cost limit")
    if message is not None and message.startswith(_SIGNED_OUT):
        return StopEvent(StopKind.SIGN_IN, message)
    text = message or "Claude reported an error"
    status = result.api_error_status
    if result.subtype == "error_max_turns":
        return RetryEvent("turn_limit", text)
    if status is None and result.api_error == _NO_CONNECTION:
        return ConnectionLostEvent(text)
    if _is_overload(status, text):
        return RateLimitEvent(None, overloaded=True)
    if status is not None and 500 <= status < 600:
        return RetryEvent("transient", text)
    return ErrorEvent(text)


def _success_event(result: _Line) -> ProviderEvent:
    if result.terminal_reason in _FINISHED:
        return CompletedEvent()
    reason = result.terminal_reason
    return ErrorEvent(f"Claude stopped before it finished its answer: {reason}")


def _result_events(line: str, result: _Line, is_error: bool) -> tuple[ProviderEvent, ...]:
    if not is_error and result.num_turns == 0 and not result.result:
        return ()
    usage = tuple(
        TokenUsageEvent(
            counts.canonicalModel or model,
            TokenCounts(
                counts.inputTokens,
                counts.outputTokens,
                counts.cacheReadInputTokens,
                counts.cacheCreationInputTokens,
            ),
            total_of=model,
        )
        for model, counts in (result.modelUsage or {}).items()
    )
    if is_error:
        return (*usage, _error_event(result))
    if result.stop_reason == "refusal":
        message = result.result or "no reason given"
        return (*usage, WaitingInputEvent(f"Claude declined this request: {message}"))
    if result.subtype == "success":
        return (*usage, _success_event(result))
    return (warning_for(line), *usage)


def _events(line: str, event: _Line) -> tuple[ProviderEvent, ...]:
    match event:
        case _Line(type="system", subtype="init", session_id=str(session_id)):
            return (SessionIdEvent(session_id),)
        case _Line(type="system", subtype=str(subtype)) if subtype in _TROUBLE_NOTICES:
            return (warning_for(line),)
        case _Line(type="system", subtype=str(subtype)) if subtype in _SYSTEM_NOTICES:
            return ()
        case _Line(type="user", message=message):
            return _results_closed(message)
        case _Line(type=notice) if notice in _NOTICES:
            return ()
        case _Line(type="assistant", message=_Message() as message):
            return _message_events(line, message)
        case _Line(type="rate_limit_event", rate_limit_info=_RateLimitInfo() as info):
            return _limit_events(line, info)
        case _Line(type="result", is_error=bool(is_error)):
            return _result_events(line, event, is_error)
        case _:
            return (warning_for(line),)


class ClaudeProvider:
    api_hosts = frozenset({"api.anthropic.com", "platform.claude.com"})
    ai_host = "api.anthropic.com"

    def __init__(self, binary: str, *, model: str | None = None) -> None:
        self._binary = binary
        self._model = model

    def build_command(
        self, prompt: str, resume_session_id: str | None, mode: str
    ) -> tuple[str, ...]:
        if mode != "autonomous":
            raise ValueError(f"Unsupported Claude mode: {mode}")
        resume = ("--resume", resume_session_id) if resume_session_id is not None else ()
        model = ("--model", self._model) if self._model is not None else ()
        return (
            self._binary,
            "--print",
            "--dangerously-skip-permissions",
            "--disallowedTools",
            ",".join((*_WEB_TOOLS, *_TOOLS_THAT_OUTLIVE_THE_ANSWER)),
            "--output-format",
            "stream-json",
            "--verbose",
            *model,
            *resume,
            "--",
            prompt,
        )

    def parse_stream_line(self, line: str) -> tuple[ProviderEvent, ...]:
        return parse_line(line, _Line, _events)

    def locked_paths(self) -> tuple[LockedPath, ...]:
        return ()

    def workspace_problem(self, workspace: Path) -> str | None:
        return None

    def limit_question(self) -> LimitQuestion:
        return claude_limit_question(self._binary)
