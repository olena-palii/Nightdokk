import json
from datetime import UTC, datetime

from hypothesis import given
from hypothesis import strategies as st

from json_lines import has_types, is_json_object, reported, shaped_objects
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.core.ports import (
    ErrorEvent,
    RateLimitEvent,
    SessionIdEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
)

PROVIDER = ClaudeProvider("/opt/bin/claude")
TYPES = ("system", "assistant", "user", "result", "rate_limit_event")
FIELDS = (
    "subtype",
    "session_id",
    "message",
    "modelUsage",
    "is_error",
    "errors",
    "result",
    "rate_limit_info",
)
TOKENS = st.integers(min_value=0)
USAGE_FIELDS = (
    "inputTokens",
    "outputTokens",
    "cacheReadInputTokens",
    "cacheCreationInputTokens",
)
QUIET_BLOCKS = (
    "text",
    "thinking",
    "redacted_thinking",
    "server_tool_use",
    "web_search_tool_result",
)
NOTICES = (
    "auth_status",
    "conversation_reset",
    "prompt_suggestion",
    "tool_progress",
    "tool_use_summary",
)
SYSTEM_NOTICES = (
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
)
QUIET_LINES: tuple[dict[str, object], ...] = (
    {"type": "user"},
    {"type": "user", "message": "hi"},
    {"type": "user", "message": {"content": "hi"}},
    {"type": "user", "message": {"content": [{"type": "text"}]}},
    *({"type": "system", "subtype": notice} for notice in SYSTEM_NOTICES),
    {"type": "assistant", "message": {"content": [{"type": block} for block in QUIET_BLOCKS]}},
    {"type": "rate_limit_event", "rate_limit_info": {"status": "allowed"}},
    {
        "type": "rate_limit_event",
        "rate_limit_info": {"status": "allowed_warning", "resetsAt": 1_760_000_000},
    },
    *({"type": notice} for notice in NOTICES),
)
FIELD_TYPES = {
    "subtype": str,
    "session_id": str,
    "modelUsage": dict,
    "is_error": bool,
    "errors": list,
    "result": str,
    "rate_limit_info": dict,
}


@given(st.text().filter(lambda text: text.strip() != "" and not is_json_object(text)))
def test_any_text_that_is_not_an_object_is_reported(text: str) -> None:
    assert reported(PROVIDER.parse_stream_line(text))


@given(st.text())
def test_a_new_line_type_is_reported(name: str) -> None:
    line = json.dumps({"type": "future:" + name})
    assert reported(PROVIDER.parse_stream_line(line))


@given(st.text(), st.none() | st.text())
def test_prompt_is_never_read_as_an_option(prompt: str, resume: str | None) -> None:
    command = PROVIDER.build_command(prompt, resume, "autonomous")
    assert command[-1] == prompt
    assert "--" in command[:-1]
    if resume is not None:
        assert resume in command[:-1]


def _may_be_quiet(line: dict[str, object]) -> bool:
    if not has_types(line, FIELD_TYPES):
        return False
    match line:
        case {
            "type": "user",
            "message": None | str() | {"content": str() | [] | [{"type": "text"}]},
        }:
            return True
        case {"type": "user"}:
            return "message" not in line
        case {"type": "system", "subtype": str(notice)}:
            return notice in SYSTEM_NOTICES
        case {"type": "assistant", "message": {"content": [] | [{"type": "text"}]}}:
            return True
        case {"type": "rate_limit_event", "rate_limit_info": {"status": "rejected"}}:
            return False
        case {"type": "rate_limit_event", "rate_limit_info": {"resetsAt": str() | {} | list()}}:
            return False
        case {"type": "rate_limit_event", "rate_limit_info": {"status": str(status)}}:
            return status in ("allowed", "allowed_warning")
        case _:
            return False


@given(shaped_objects(TYPES, FIELDS))
def test_any_shape_of_a_known_line_is_read_or_reported(line: dict[str, object]) -> None:
    text = json.dumps(line)
    events = PROVIDER.parse_stream_line(text)
    assert events or _may_be_quiet(line)


@given(st.sampled_from(QUIET_LINES))
def test_a_line_that_says_nothing_new_gives_no_event(line: dict[str, object]) -> None:
    assert PROVIDER.parse_stream_line(json.dumps(line)) == ()


@given(
    st.sampled_from(QUIET_LINES),
    st.sampled_from(FIELDS),
    st.integers(),
)
def test_a_broken_field_is_reported_on_a_quiet_line(
    line: dict[str, object], field: str, value: int
) -> None:
    assert reported(PROVIDER.parse_stream_line(json.dumps({**line, field: value})))


INCOMPLETE_LINES: tuple[dict[str, object], ...] = (
    {"type": "system", "subtype": "init"},
    {"type": "result", "subtype": "future", "is_error": False},
    {"type": "assistant", "message": {"content": [{"type": "tool_use"}]}},
    {
        "type": "assistant",
        "message": {"content": [{"type": "tool_use", "name": "AskUserQuestion", "input": {}}]},
    },
    {"type": "assistant", "message": {"content": "text"}},
    {"type": "rate_limit_event", "rate_limit_info": {"status": "rejected"}},
    {"type": "rate_limit_event", "rate_limit_info": {"status": "allowed", "resetsAt": "soon"}},
)


@given(st.sampled_from(INCOMPLETE_LINES))
def test_a_known_line_without_what_it_needs_is_reported(line: dict[str, object]) -> None:
    assert reported(PROVIDER.parse_stream_line(json.dumps(line)))


@given(st.text())
def test_a_new_system_notice_is_reported(name: str) -> None:
    line = json.dumps({"type": "system", "subtype": "future:" + name})
    assert reported(PROVIDER.parse_stream_line(line))


@given(st.lists(st.sampled_from(("text", "thinking", "tool_use")) | st.text(), max_size=5))
def test_every_content_block_is_read_or_reported(types: list[str]) -> None:
    content = [{"type": block, "name": "Read"} for block in types]
    line = json.dumps({"type": "assistant", "message": {"content": content}})
    events = PROVIDER.parse_stream_line(line)
    assert len(events) == sum(block not in QUIET_BLOCKS for block in types)


@given(st.text(), st.lists(st.text().filter(lambda name: name != "AskUserQuestion"), max_size=4))
def test_session_id_and_tool_calls_keep_their_values(session_id: str, tools: list[str]) -> None:
    init = {"type": "system", "subtype": "init", "session_id": session_id}
    content = [{"type": "tool_use", "name": name} for name in tools]
    assistant = {"type": "assistant", "message": {"content": content}}
    assert PROVIDER.parse_stream_line(json.dumps(init)) == (SessionIdEvent(session_id),)
    assert PROVIDER.parse_stream_line(json.dumps(assistant)) == tuple(
        ToolCallEvent(tool, running=True) for tool in tools
    )


@given(st.integers(min_value=1, max_value=5))
def test_every_tool_result_in_a_message_is_counted(count: int) -> None:
    line = {"type": "user", "message": {"content": [{"type": "tool_result"}] * count}}
    assert PROVIDER.parse_stream_line(json.dumps(line)) == (ToolResultEvent(count),)


@given(TOKENS, TOKENS, TOKENS, TOKENS)
def test_a_failed_result_keeps_its_tokens_and_errors(
    read: int, written: int, cached: int, write: int
) -> None:
    usage = dict(zip(USAGE_FIELDS, (read, written, cached, write), strict=True))
    line = {
        "type": "result",
        "subtype": "error_during_execution",
        "is_error": True,
        "errors": ["first", "second"],
        "modelUsage": {"opus": usage},
    }
    assert PROVIDER.parse_stream_line(json.dumps(line)) == (
        TokenUsageEvent("opus", TokenCounts(read, written, cached, write), "opus"),
        ErrorEvent("first\nsecond"),
    )


@given(st.sampled_from(USAGE_FIELDS), st.integers(max_value=-1))
def test_negative_token_counts_are_reported_not_counted(field: str, value: int) -> None:
    usage = {**dict.fromkeys(USAGE_FIELDS, 1), field: value}
    line = {"type": "result", "subtype": "success", "is_error": False, "modelUsage": {"m": usage}}
    events = PROVIDER.parse_stream_line(json.dumps(line))
    assert reported(events)
    assert len(events) == 1


@given(st.integers(min_value=0, max_value=4_000_000_000))
def test_a_reset_time_of_this_century_is_kept(resets_at: int) -> None:
    info = {"status": "rejected", "resetsAt": resets_at}
    line = json.dumps({"type": "rate_limit_event", "rate_limit_info": info})
    assert PROVIDER.parse_stream_line(line) == (
        RateLimitEvent(datetime.fromtimestamp(resets_at, UTC)),
    )


@given(st.integers())
def test_any_reset_time_gives_a_limit_or_a_report(resets_at: int) -> None:
    info = {"status": "rejected", "resetsAt": resets_at}
    line = json.dumps({"type": "rate_limit_event", "rate_limit_info": info})
    (event,) = PROVIDER.parse_stream_line(line)
    if isinstance(event, RateLimitEvent) and event.resets_at is not None:
        assert event.resets_at.timestamp() == resets_at
    else:
        assert reported((event,))
