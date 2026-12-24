import json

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


@given(shaped_objects(TYPES, FIELDS))
def test_any_shape_of_a_known_line_is_read_or_reported(line: dict[str, object]) -> None:
    text = json.dumps(line)
    events = PROVIDER.parse_stream_line(text)
    silent = line["type"] in ("assistant", "rate_limit_event", "system", "user")
    assert reported(events) or events or silent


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


@given(st.integers())
def test_any_reset_time_gives_a_limit_or_a_report(resets_at: int) -> None:
    info = {"status": "rejected", "resetsAt": resets_at}
    line = json.dumps({"type": "rate_limit_event", "rate_limit_info": info})
    (event,) = PROVIDER.parse_stream_line(line)
    if isinstance(event, RateLimitEvent) and event.resets_at is not None:
        assert event.resets_at.timestamp() == resets_at
    else:
        assert reported((event,))
