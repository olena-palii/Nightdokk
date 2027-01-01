import json
from datetime import UTC, datetime

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.adapters.providers.codex_limits import codex_limit_question
from nightdokk.core.provider_limits import LimitReading

QUESTION = codex_limit_question("codex")
SENT = [json.loads(line) for line in QUESTION.input_lines]
ASKED = SENT[-1]
RESET = datetime(2026, 9, 1, 12, tzinfo=UTC)

moments = st.datetimes(datetime(2020, 1, 1), datetime(2100, 1, 1), timezones=st.just(UTC)).map(
    lambda moment: moment.replace(microsecond=0)
)
json_values = st.recursive(
    st.none() | st.booleans() | st.integers() | st.floats() | st.text(),
    lambda inner: st.lists(inner, max_size=3) | st.dictionaries(st.text(), inner, max_size=3),
    max_leaves=5,
)


def _window(used: int, minutes: int | None, resets_at: datetime | None = RESET) -> object:
    seconds = None if resets_at is None else int(resets_at.timestamp())
    return {"usedPercent": used, "windowDurationMins": minutes, "resetsAt": seconds}


def _answer(limit: object, **result: object) -> str:
    return json.dumps({"id": ASKED["id"], "result": {"rateLimits": limit, **result}})


@given(st.integers(0, 250), moments, st.integers(0, 100), st.none() | moments)
def test_what_is_left_is_what_was_not_used(
    five_hours: int, resets_at: datetime, week: int, week_resets_at: datetime | None
) -> None:
    short, long = _window(five_hours, 300, resets_at), _window(week, 10080, week_resets_at)
    five = LimitReading("5h", max(0, 100 - five_hours), resets_at)
    seven = LimitReading("7d", 100 - week, week_resets_at)
    answer = _answer({"primary": short, "secondary": long})
    swapped = _answer({"primary": long, "secondary": short})
    assert QUESTION.read_answer(answer) == (five, seven)
    assert QUESTION.read_answer(swapped) == (seven, five)


@given(st.text() | json_values.map(json.dumps))
def test_other_output_is_never_taken_for_an_answer(line: str) -> None:
    assert QUESTION.read_answer(line) is None


def test_the_reply_to_the_greeting_and_notices_are_skipped() -> None:
    greeting = {"id": SENT[0]["id"], "result": {"userAgent": "nightdokk/0.177.4"}}
    notice = {"method": "account/rateLimits/updated", "params": {"rateLimits": None}}
    assert QUESTION.read_answer(json.dumps(greeting)) is None
    assert QUESTION.read_answer(json.dumps(notice)) is None
    assert QUESTION.read_answer(json.dumps({"id": ASKED["id"]})) is None


def test_a_window_without_a_length_is_not_guessed() -> None:
    windows = {"primary": _window(10, None), "secondary": _window(20, 10080)}
    assert QUESTION.read_answer(_answer(windows)) == (LimitReading("7d", 80, RESET),)


@pytest.mark.parametrize(
    "change", [{"usedPercent": "10"}, {"usedPercent": True}, {"usedPercent": -1}, {"resetsAt": "x"}]
)
def test_a_window_that_looks_different_is_no_answer(change: dict[str, object]) -> None:
    window = {"usedPercent": 10, "windowDurationMins": 300, "resetsAt": 1_784_000_000, **change}
    assert QUESTION.read_answer(_answer({"primary": window})) is None


def test_a_window_of_another_length_is_left_out() -> None:
    windows = {"primary": _window(10, 43200), "secondary": _window(20, 10080)}
    assert QUESTION.read_answer(_answer(windows)) == (LimitReading("7d", 80, RESET),)


def test_only_the_limit_that_agents_use_counts() -> None:
    agents = {"limitId": "codex", "primary": _window(10, 300)}
    other = {"limitId": "codex_other", "primary": _window(99, 300)}
    by_id = {"codex": agents, "codex_other": other}
    expected = (LimitReading("5h", 90, RESET),)
    assert QUESTION.read_answer(_answer(other, rateLimitsByLimitId=by_id)) == expected
    assert QUESTION.read_answer(_answer(agents, rateLimitsByLimitId=None)) == expected
    assert QUESTION.read_answer(_answer(other)) == ()


def test_an_account_without_limits_gives_an_empty_answer() -> None:
    for account in ("chatgpt", "codex account"):
        message = f"{account} authentication required to read rate limits"
        refused = {"code": -32600, "message": message}
        assert QUESTION.read_answer(json.dumps({"id": ASKED["id"], "error": refused})) == ()
    assert QUESTION.read_answer(_answer({"primary": None, "secondary": None})) == ()


@pytest.mark.parametrize(
    ("code", "message"),
    [(-32603, "failed to fetch codex rate limits"), (-32600, "failed to load configuration")],
)
def test_limits_that_could_not_be_read_are_a_failure_not_an_empty_answer(
    code: int, message: str
) -> None:
    failed = {"code": code, "message": message}
    with pytest.raises(RuntimeError, match=message):
        QUESTION.read_answer(json.dumps({"id": ASKED["id"], "error": failed}))


def test_the_question_starts_no_turn() -> None:
    assert QUESTION.command == ("codex", "app-server")
    assert [message["method"] for message in SENT] == [
        "initialize",
        "initialized",
        "account/rateLimits/read",
    ]
