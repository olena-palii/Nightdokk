from datetime import UTC, datetime, timedelta

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import LimitWindow
from nightdokk.core.queue_holds import limit_hold

NOW = datetime(2026, 12, 11, tzinfo=UTC)
MARGIN = timedelta(minutes=1)

moments = st.integers(-3000, 3000).map(lambda minutes: NOW + timedelta(minutes=minutes))
resets = st.lists(moments, max_size=3)
windows = st.lists(
    st.builds(
        LimitWindow,
        provider=st.sampled_from(["claude", "codex"]),
        account_id=st.just("default"),
        window_kind=st.sampled_from(["5h", "7d"]),
        remaining_pct=st.sampled_from([0.0, 40.0]),
        resets_at=st.none() | moments,
        source=st.just("provider_telemetry"),
        updated_at=st.just(NOW),
    ),
    max_size=4,
)


@given(windows, resets)
def test_a_limit_holds_exactly_while_one_of_its_resets_is_still_to_come(
    windows: list[LimitWindow], resets: list[datetime]
) -> None:
    used_up = [
        window.resets_at
        for window in windows
        if (window.provider, window.remaining_pct) == ("claude", 0.0) and window.resets_at
    ]
    hold = limit_hold("claude", windows, resets, NOW)
    assert (hold is not None) == any(reset + MARGIN > NOW for reset in [*used_up, *resets])


@given(windows, resets)
def test_a_limit_hold_is_over_at_the_moment_it_names(
    windows: list[LimitWindow], resets: list[datetime]
) -> None:
    hold = limit_hold("claude", windows, resets, NOW)
    if hold is not None:
        assert hold.until is not None and hold.until > NOW and hold.provider == "claude"
        assert limit_hold("claude", windows, resets, hold.until) is None
