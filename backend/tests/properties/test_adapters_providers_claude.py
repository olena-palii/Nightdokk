import json
from datetime import UTC, datetime

from hypothesis import given
from hypothesis import strategies as st

from json_lines import is_json_object, reported, shaped_objects
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.core.ports import RateLimitEvent, SessionIdEvent, ToolCallEvent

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
QUIET_LINES: tuple[dict[str, object], ...] = (
    {"type": "user"},
    {"type": "system", "subtype": "status"},
    {"type": "assistant", "message": {"content": [{"type": "text"}]}},
    {"type": "rate_limit_event", "rate_limit_info": {"status": "allowed"}},
)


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
    match line:
        case {"type": "user", "message": None | str() | {"content": str() | []}}:
            return True
        case {"type": "user"}:
            return "message" not in line
        case {"type": "system", "subtype": str(notice)}:
            return notice not in ("init", "permission_denied", "model_refusal_no_fallback")
        case {"type": "assistant", "message": {"content": []}}:
            return True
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
    st.sampled_from(("session_id", "message", "result", "errors", "modelUsage")),
    st.integers(),
)
def test_a_broken_field_is_reported_on_a_quiet_line(
    line: dict[str, object], field: str, value: int
) -> None:
    assert reported(PROVIDER.parse_stream_line(json.dumps({**line, field: value})))


@given(st.text())
def test_a_new_system_notice_is_reported(name: str) -> None:
    line = json.dumps({"type": "system", "subtype": "future:" + name})
    assert reported(PROVIDER.parse_stream_line(line))


@given(st.lists(st.sampled_from(("text", "thinking", "tool_use")) | st.text(), max_size=5))
def test_every_content_block_is_read_or_reported(types: list[str]) -> None:
    content = [{"type": block, "name": "Read"} for block in types]
    line = json.dumps({"type": "assistant", "message": {"content": content}})
    events = PROVIDER.parse_stream_line(line)
    silent = ("text", "thinking", "redacted_thinking", "server_tool_use", "web_search_tool_result")
    assert len(events) == sum(block not in silent for block in types)


@given(st.text(), st.lists(st.text().filter(lambda name: name != "AskUserQuestion"), max_size=4))
def test_session_id_and_tool_calls_keep_their_values(session_id: str, tools: list[str]) -> None:
    init = {"type": "system", "subtype": "init", "session_id": session_id}
    content = [{"type": "tool_use", "name": name} for name in tools]
    assistant = {"type": "assistant", "message": {"content": content}}
    assert PROVIDER.parse_stream_line(json.dumps(init)) == (SessionIdEvent(session_id),)
    assert PROVIDER.parse_stream_line(json.dumps(assistant)) == tuple(
        ToolCallEvent(tool, running=True) for tool in tools
    )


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
