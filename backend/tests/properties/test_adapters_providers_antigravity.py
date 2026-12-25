import json

from hypothesis import given
from hypothesis import strategies as st

from json_lines import is_json_object, reported, shaped_objects
from nightdokk.adapters.providers.antigravity import AntigravityProvider
from nightdokk.core.ports import (
    CompletedEvent,
    ErrorEvent,
    TokenCounts,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
)

PROVIDER = AntigravityProvider("/opt/bin/agy")
FIELDS = ("conversation_id", "step_update", "result")
TOKENS = st.integers(min_value=0)
QUIET_STEPS = ("user_input", "agent_response", "system_message", "unknown")


@given(st.text().filter(lambda text: text.strip() != "" and not is_json_object(text)))
def test_any_text_that_is_not_an_object_is_reported(text: str) -> None:
    assert reported(PROVIDER.parse_stream_line(text))


@given(st.text())
def test_a_new_line_type_is_reported(name: str) -> None:
    line = json.dumps({"event": "future:" + name})
    assert reported(PROVIDER.parse_stream_line(line))


@given(st.text(), st.none() | st.text())
def test_prompt_is_never_read_as_an_option(prompt: str, resume: str | None) -> None:
    command = PROVIDER.build_command(prompt, resume, "autonomous")
    assert command[-1] == f"--print={prompt}"
    if resume is not None:
        assert resume in command[:-1]


def _may_be_quiet(line: dict[str, object]) -> bool:
    match line:
        case {"event": "step_update", "step_update": {"step_type": str(step), "state": str(state)}}:
            return step in QUIET_STEPS and state in ("ACTIVE", "DONE", "ERROR")
        case _:
            return False


@given(shaped_objects(("init", "step_update", "result"), FIELDS, key="event"))
def test_any_shape_of_a_known_line_is_read_or_reported(line: dict[str, object]) -> None:
    text = json.dumps(line)
    events = PROVIDER.parse_stream_line(text)
    assert events or _may_be_quiet(line)


@given(st.sampled_from(QUIET_STEPS), st.sampled_from(("missing", None, 1, "FUTURE")))
def test_a_quiet_step_with_a_broken_state_is_reported(step_type: str, state: object) -> None:
    step = (
        {"step_type": step_type} if state == "missing" else {"step_type": step_type, "state": state}
    )
    line = json.dumps({"event": "step_update", "step_update": step})
    assert reported(PROVIDER.parse_stream_line(line))


@given(st.sampled_from(QUIET_STEPS), st.sampled_from(FIELDS), st.integers())
def test_a_broken_field_is_reported_on_a_quiet_line(step_type: str, field: str, value: int) -> None:
    step = {"step_type": step_type, "state": "DONE"}
    line = json.dumps({"event": "step_update", "step_update": step, field: value})
    assert reported(PROVIDER.parse_stream_line(line))


@given(
    st.sampled_from(("tool", "subagent", *QUIET_STEPS)) | st.text(),
    st.sampled_from(("ACTIVE", "DONE", "ERROR")),
    st.text(),
)
def test_every_tool_step_is_a_call_and_then_a_result(step_type: str, state: str, tool: str) -> None:
    step = {"step_type": step_type, "state": state, "tool_name": tool}
    line = json.dumps({"event": "step_update", "step_update": step})
    events = PROVIDER.parse_stream_line(line)
    if step_type in ("tool", "subagent"):
        call = ToolCallEvent(tool, running=True)
        assert events == ((call,) if state == "ACTIVE" else (ToolResultEvent(1),))
    elif step_type in QUIET_STEPS:
        assert events == ()
    else:
        assert reported(events)


@given(st.sampled_from(("tool", "subagent")), st.sampled_from(("ACTIVE", "DONE", "ERROR")))
def test_a_tool_step_without_a_name_is_reported(step_type: str, state: str) -> None:
    step = {"step_type": step_type, "state": state}
    line = json.dumps({"event": "step_update", "step_update": step})
    assert reported(PROVIDER.parse_stream_line(line))


@given(
    st.sampled_from(("input_tokens", "output_tokens", "cache_read_tokens")),
    st.integers(max_value=-1),
)
def test_negative_token_counts_are_reported_not_counted(field: str, value: int) -> None:
    usage = {"input_tokens": 1, "output_tokens": 1, "cache_read_tokens": 1, field: value}
    line = json.dumps({"event": "result", "result": {"status": "SUCCESS", "usage": usage}})
    events = PROVIDER.parse_stream_line(line)
    assert reported(events)
    assert len(events) == 1


@given(st.text(min_size=1))
def test_token_usage_names_the_chosen_model(model: str) -> None:
    usage = {"input_tokens": 1, "output_tokens": 2, "cache_read_tokens": 3}
    line = json.dumps({"event": "result", "result": {"status": "SUCCESS", "usage": usage}})
    events = AntigravityProvider("agy", model=model).parse_stream_line(line)
    assert events[0] == TokenUsageEvent(model, TokenCounts(1, 2, 3))


@given(st.tuples(TOKENS, TOKENS, TOKENS), st.booleans(), st.text(min_size=1))
def test_result_keeps_token_counts_and_ends_one_way(
    counts: tuple[int, int, int], failed: bool, error: str
) -> None:
    read, written, cached = counts
    usage = {"input_tokens": read, "output_tokens": written, "cache_read_tokens": cached}
    result = {"status": "ERROR" if failed else "SUCCESS", "error": error, "usage": usage}
    assert PROVIDER.parse_stream_line(json.dumps({"event": "result", "result": result})) == (
        TokenUsageEvent(None, TokenCounts(read, written, cached)),
        ErrorEvent(error) if failed else CompletedEvent(),
    )
