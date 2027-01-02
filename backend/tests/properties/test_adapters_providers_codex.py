import json

from hypothesis import given
from hypothesis import strategies as st

from json_lines import has_types, is_json_object, reported, shaped_objects
from nightdokk.adapters.providers.codex import CodexProvider
from nightdokk.core.connection import ReconnectingEvent
from nightdokk.core.ports import (
    CompletedEvent,
    ErrorEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
)

PROVIDER = CodexProvider("/opt/bin/codex")
TYPES = (
    "thread.started",
    "turn.started",
    "item.completed",
    "turn.completed",
    "turn.failed",
    "error",
)
FIELDS = ("thread_id", "item", "usage", "error", "message")
TOKENS = st.integers(min_value=0)
ITEM_EVENTS = ("item.started", "item.updated", "item.completed")
TOOL_ITEMS = ("command_execution", "mcp_tool_call", "file_change", "web_search")
QUIET_ITEMS = ("agent_message", "reasoning", "collab_tool_call", "todo_list")
QUIET_LINES: tuple[dict[str, object], ...] = (
    {"type": "turn.started"},
    *({"type": kind, "item": {"type": item}} for kind in ITEM_EVENTS for item in QUIET_ITEMS),
    *({"type": "item.updated", "item": {"type": item}} for item in TOOL_ITEMS),
)
FIELD_TYPES = {"thread_id": str, "item": dict, "usage": dict, "error": dict, "message": str}


@given(st.text().filter(lambda text: text.strip() != "" and not is_json_object(text)))
def test_any_text_that_is_not_an_object_is_reported(text: str) -> None:
    assert reported(PROVIDER.parse_stream_line(text))


@given(st.text())
def test_a_new_line_type_is_reported(name: str) -> None:
    line = json.dumps({"type": "future:" + name})
    assert reported(PROVIDER.parse_stream_line(line))


@given(st.integers(max_value=-1))
def test_negative_token_counts_are_reported_not_counted(value: int) -> None:
    usage = {"input_tokens": value, "cached_input_tokens": 50, "output_tokens": 20}
    line = json.dumps({"type": "turn.completed", "usage": usage})
    events = PROVIDER.parse_stream_line(line)
    assert reported(events)
    assert len(events) == 1


@given(st.text(), st.none() | st.text())
def test_prompt_is_never_read_as_an_option(prompt: str, resume: str | None) -> None:
    command = PROVIDER.build_command(prompt, resume, "autonomous")
    assert command[-1] == prompt
    assert "--" in command[:-1]
    if resume is not None:
        assert resume in command[:-1]


def _may_be_quiet(line: dict[str, object]) -> bool:
    if not has_types(line, FIELD_TYPES) or {} in line.values():
        return False
    match line:
        case {"type": "turn.started"}:
            return True
        case {"type": "item.completed", "item": {"type": str(item)}}:
            return item in QUIET_ITEMS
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
    st.sampled_from(("thread_id", "item", "usage", "error", "message")),
    st.integers(),
)
def test_a_broken_field_is_reported_on_a_quiet_line(
    line: dict[str, object], field: str, value: int
) -> None:
    assert reported(PROVIDER.parse_stream_line(json.dumps({**line, field: value})))


@given(st.sampled_from(TOOL_ITEMS))
def test_every_tool_item_is_a_call_and_then_a_result(item: str) -> None:
    started, completed = (
        PROVIDER.parse_stream_line(json.dumps({"type": kind, "item": {"type": item}}))
        for kind in ("item.started", "item.completed")
    )
    assert started == (ToolCallEvent(item, running=True),)
    assert completed == (ToolResultEvent(1),)


@given(st.sampled_from(ITEM_EVENTS), st.text())
def test_a_new_item_type_is_reported(kind: str, name: str) -> None:
    line = json.dumps({"type": kind, "item": {"type": "future:" + name}})
    assert reported(PROVIDER.parse_stream_line(line))


@given(TOKENS, TOKENS, TOKENS, TOKENS)
def test_token_counts_keep_their_values(read: int, written: int, cached: int, write: int) -> None:
    usage = {
        "input_tokens": read,
        "output_tokens": written,
        "cached_input_tokens": cached,
        "cache_write_input_tokens": write,
    }
    line = json.dumps({"type": "turn.completed", "usage": usage})
    assert PROVIDER.parse_stream_line(line) == (
        TokenUsageEvent(None, TokenCounts(read, written, cached, write)),
        CompletedEvent(),
    )


@given(st.text())
def test_a_reconnect_is_reported_and_does_not_end_the_turn(progress: str) -> None:
    line = json.dumps({"type": "error", "message": "Reconnecting... " + progress})
    events = PROVIDER.parse_stream_line(line)
    assert reported(events)
    assert events[-1] == ReconnectingEvent("Reconnecting... " + progress)


@given(
    st.text().filter(lambda text: not text.startswith("Reconnecting... "))
    | st.text().map("Gave up. Reconnecting... ".__add__)
)
def test_a_failure_without_a_failed_turn_keeps_its_message(message: str) -> None:
    line = json.dumps({"type": "error", "message": message})
    assert PROVIDER.parse_stream_line(line) == (ErrorEvent(message),)
