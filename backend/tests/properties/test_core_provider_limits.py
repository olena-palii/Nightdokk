from datetime import UTC, datetime, timedelta
from typing import Literal

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import LimitWindow
from nightdokk.core.provider_limits import is_used_up

NOW = datetime(2026, 12, 11, tzinfo=UTC)
LAST = timedelta(hours=2)

type LimitWindowSource = Literal["provider_telemetry", "rate_limit_signal"]

ages = st.timedeltas(timedelta(), timedelta(hours=9))
sources = st.sampled_from(["provider_telemetry", "rate_limit_signal"])


def _window(source: LimitWindowSource, left: float) -> LimitWindow:
    return LimitWindow(
        provider="codex",
        account_id="default",
        window_kind="7d",
        remaining_pct=left,
        resets_at=NOW + timedelta(days=3),
        source=source,
        updated_at=NOW,
    )


@given(st.floats(0.1, 100), ages)
def test_nothing_is_used_up_while_some_is_left(left: float, age: timedelta) -> None:
    assert not is_used_up(_window("provider_telemetry", left), NOW + age)


@given(sources, ages)
def test_a_used_up_number_counts_for_two_hours_and_a_refusal_longer(
    source: LimitWindowSource, age: timedelta
) -> None:
    lasts = age <= LAST or source == "rate_limit_signal"
    assert is_used_up(_window(source, 0.0), NOW + age) == lasts
