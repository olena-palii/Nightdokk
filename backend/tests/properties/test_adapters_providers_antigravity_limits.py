import json
import os
import subprocess
from datetime import UTC, datetime
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.adapters.providers.antigravity_limits import antigravity_limit_question
from nightdokk.core.provider_limits import LimitReading

QUESTION = antigravity_limit_question("agy")
RESET = datetime(2026, 9, 1, 12, tzinfo=UTC)

moments = st.datetimes(datetime(2020, 1, 1), datetime(2100, 1, 1), timezones=st.just(UTC))
json_values = st.recursive(
    st.none() | st.booleans() | st.integers() | st.floats() | st.text(),
    lambda inner: st.lists(inner, max_size=3) | st.dictionaries(st.text(), inner, max_size=3),
    max_leaves=5,
)


def _bucket(window: object, left: object, reset: datetime = RESET, **other: object) -> object:
    name = f"gemini-{window}"
    times = {"remaining_fraction": left, "reset_time": reset.isoformat()}
    return {"id": name, "name": "Limit Remaining", "window": window, **times, **other}


def _answer(*buckets: object, status: str = "SUCCESS") -> str:
    groups = [{"name": "Models", "buckets": [bucket]} for bucket in buckets]
    return json.dumps({"status": status, "command": {"name": "usage", "data": {"groups": groups}}})


@given(st.floats(0, 1), moments, st.floats(0, 1), moments)
def test_what_is_left_is_the_fraction_as_a_percentage(
    five_hours: float, resets_at: datetime, week: float, week_resets_at: datetime
) -> None:
    line = _answer(_bucket("5h", five_hours, resets_at), _bucket("weekly", week, week_resets_at))
    assert QUESTION.read_answer(line) == (
        LimitReading("5h", five_hours * 100, resets_at),
        LimitReading("7d", week * 100, week_resets_at),
    )


@given(st.text() | json_values.map(json.dumps))
def test_other_output_is_never_taken_for_an_answer(line: str) -> None:
    assert QUESTION.read_answer(line) is None


def test_only_the_common_limits_of_the_default_model_count() -> None:
    line = _answer(
        _bucket("5h", 0.5),
        _bucket("weekly", 0.25, id="gemini-argon-wtu-weekly"),
        _bucket("5h", 0.1, id="3p-5h"),
        {"id": "future", "window": {}, "remaining_fraction": "unknown"},
        _bucket("weekly", 0.1, disabled=True),
    )
    assert QUESTION.read_answer(line) == (LimitReading("5h", 50, RESET),)


@pytest.mark.parametrize(
    "bucket",
    [
        *(_bucket("5h", left) for left in (None, "0.5", True, 1.01, -0.1)),
        _bucket("weekly", 0.5, id="gemini-5h"),
        _bucket("5h", 0.5, reset_time="tomorrow"),
        _bucket("5h", 0.5, id=5),
        {"window": "5h", "remaining_fraction": 0.5},
    ],
)
def test_a_limit_that_looks_different_is_no_answer(bucket: object) -> None:
    assert QUESTION.read_answer(_answer(bucket)) is None


def test_a_window_that_has_not_started_has_no_reset() -> None:
    line = _answer(_bucket("5h", 1, datetime.fromtimestamp(0, UTC)))
    assert QUESTION.read_answer(line) == (LimitReading("5h", 100, None),)


def test_an_account_without_these_limits_gives_an_empty_answer() -> None:
    signed_out = "Error: Please sign in to view account usage. Launch the CLI without arguments."
    assert QUESTION.read_answer(signed_out) == ()
    assert QUESTION.read_answer(_answer({"id": "gemini-a", "remaining_fraction": 1})) == ()


def _without_buckets(description: object) -> str:
    groups = [{"name": "Models", "description": description, "buckets": None}]
    return json.dumps(
        {"status": "SUCCESS", "command": {"name": "usage", "data": {"groups": groups}}}
    )


def test_an_account_whose_administrator_sees_the_usage_has_no_limits_to_show() -> None:
    line = _without_buckets("Please contact your administrator for usage details.")
    assert QUESTION.read_answer(line) == ()


def test_an_explanation_in_another_form_is_no_answer() -> None:
    line = _without_buckets({"text": "Contact your administrator for usage details."})
    assert QUESTION.read_answer(line) is None


@pytest.mark.parametrize("line", [_answer(), _without_buckets(None), _without_buckets("Gemini")])
def test_an_unexplained_empty_answer_is_a_failure(line: str) -> None:
    with pytest.raises(RuntimeError, match="without any usage limits"):
        QUESTION.read_answer(line)


def test_an_answer_that_reports_a_failure_is_no_answer() -> None:
    assert QUESTION.read_answer(_answer(_bucket("5h", 0.5), status="ERROR")) is None


@pytest.mark.parametrize("indent", [None, 2])
def test_the_program_may_spread_its_answer_over_lines(tmp_path: Path, indent: int | None) -> None:
    answer = json.dumps(json.loads(_answer(_bucket("5h", 0.5))), indent=indent)
    program = tmp_path / "agy"
    program.write_text(f"#!/bin/sh\n[ \"$*\" = 'usage --json' ] && cat <<'E'\n{answer}\nE\n")
    program.chmod(0o755)
    path = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}"}
    output = subprocess.run(QUESTION.command, check=True, capture_output=True, text=True, env=path)
    (line,) = output.stdout.splitlines()
    assert QUESTION.read_answer(line) == (LimitReading("5h", 50, RESET),)
