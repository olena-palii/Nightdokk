import json
from datetime import UTC, datetime

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.adapters.providers.claude_limits import claude_limit_question
from nightdokk.core.provider_limits import LimitReading

QUESTION = claude_limit_question("claude")
(ASKED,) = (json.loads(line) for line in QUESTION.input_lines)

moments = st.datetimes(datetime(2020, 1, 1), datetime(2100, 1, 1), timezones=st.just(UTC))
json_values = st.recursive(
    st.none() | st.booleans() | st.integers() | st.floats() | st.text(),
    lambda inner: st.lists(inner, max_size=3) | st.dictionaries(st.text(), inner, max_size=3),
    max_leaves=5,
)


def _answer(rate_limits: object, **reply: object) -> str:
    response = {"rate_limits_available": rate_limits is not None, "rate_limits": rate_limits}
    fields = {"subtype": "success", "request_id": ASKED["request_id"], "response": response}
    return json.dumps({"type": "control_response", "response": {**fields, **reply}})


@given(st.floats(0, 250), moments, st.integers(0, 100), st.none() | moments)
def test_what_is_left_is_what_was_not_used(
    five_hours: float, resets_at: datetime, week: int, week_resets_at: datetime | None
) -> None:
    line = _answer(
        {
            "five_hour": {"utilization": five_hours, "resets_at": resets_at.isoformat()},
            "seven_day": {
                "utilization": week,
                "resets_at": week_resets_at and week_resets_at.isoformat(),
            },
            "seven_day_opus": None,
        }
    )
    assert QUESTION.read_answer(line) == (
        LimitReading("5h", max(0.0, 100 - five_hours), resets_at),
        LimitReading("7d", 100 - week, week_resets_at),
    )


@given(st.text() | json_values.map(json.dumps))
def test_other_output_is_never_taken_for_an_answer(line: str) -> None:
    assert QUESTION.read_answer(line) is None


def test_an_account_without_these_limits_gives_an_empty_answer() -> None:
    assert QUESTION.read_answer(_answer(None)) == ()
    assert QUESTION.read_answer(_answer({"five_hour": None, "seven_day": {}})) == ()


@pytest.mark.parametrize(
    "reply",
    [
        {"subtype": "error", "response": None},
        {"response": {"rate_limits_available": True, "rate_limits": None}},
    ],
)
def test_limits_that_could_not_be_read_are_a_failure_not_an_empty_answer(
    reply: dict[str, object],
) -> None:
    with pytest.raises(RuntimeError, match="could not read"):
        QUESTION.read_answer(_answer(None, **reply))


def test_an_answer_to_another_request_is_skipped() -> None:
    windows = {"five_hour": {"utilization": 10, "resets_at": None}}
    assert QUESTION.read_answer(_answer(windows, request_id="other")) is None
    assert QUESTION.read_answer(_answer(windows)) == (LimitReading("5h", 90, None),)


def test_the_question_starts_no_turn_and_loads_no_settings_of_an_agent() -> None:
    assert ASKED["request"] == {"subtype": "get_usage"}
    assert QUESTION.command[0] == "claude"
    sources = QUESTION.command.index("--setting-sources")
    assert QUESTION.command[sources + 1] == ""
    assert "--strict-mcp-config" in QUESTION.command


@pytest.mark.parametrize(
    "window",
    [{"utilization": "10"}, {"utilization": True}, {"utilization": 10, "resets_at": 1_784_000_000}],
)
def test_a_window_that_looks_different_is_no_answer(window: dict[str, object]) -> None:
    assert QUESTION.read_answer(_answer({"five_hour": window})) is None
