from datetime import UTC, datetime, timedelta

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import LimitWindow
from nightdokk.core.queue_holds import ProviderEvidence, limit_hold, sign_in_hold

NOW = datetime(2026, 12, 11, tzinfo=UTC)

moments = st.integers(-3000, 3000).map(lambda minutes: NOW + timedelta(minutes=minutes))
past = st.integers(0, 3000).map(lambda minutes: NOW - timedelta(minutes=minutes))
evidence = st.builds(
    ProviderEvidence,
    limit_resets=st.lists(moments, max_size=3).map(tuple),
    signed_out_at=st.none() | past,
    worked_since=st.booleans(),
    running=st.lists(past, max_size=3).map(tuple),
    starting=st.lists(past, max_size=3).map(tuple),
)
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


@given(windows, evidence)
def test_a_limit_holds_until_a_later_moment_and_never_longer(
    windows: list[LimitWindow], evidence: ProviderEvidence
) -> None:
    hold = limit_hold("claude", windows, evidence, NOW)
    if hold is None:
        return
    assert hold.until is not None and hold.provider == "claude"
    assert hold.until + timedelta(minutes=10) > NOW
    after = hold.until + timedelta(minutes=10)
    assert limit_hold("claude", windows, evidence, after) is None


@given(windows, evidence)
def test_a_used_up_window_holds_only_its_own_provider(
    windows: list[LimitWindow], evidence: ProviderEvidence
) -> None:
    used_up = any(
        window.provider == "claude"
        and window.remaining_pct == 0
        and window.resets_at is not None
        and window.resets_at > NOW
        for window in windows
    )
    assert not used_up or limit_hold("claude", windows, evidence, NOW) is not None
    others = [window for window in windows if window.provider != "claude"]
    assert limit_hold("claude", others, ProviderEvidence(), NOW) is None


@given(evidence)
def test_a_sign_in_failure_holds_for_an_hour_unless_a_later_session_worked(
    evidence: ProviderEvidence,
) -> None:
    hold = sign_in_hold("claude", evidence, NOW)
    failed = evidence.signed_out_at
    proven = evidence.worked_since or any(
        NOW - begun >= timedelta(minutes=10) for begun in evidence.running
    )
    if failed is None or proven:
        assert hold is None
    elif (
        evidence.running
        or NOW - failed < timedelta(hours=1)
        or any(NOW - created < timedelta(hours=1) for created in evidence.starting)
    ):
        assert hold is not None
    else:
        assert hold is None


@given(evidence)
def test_a_sign_in_hold_is_over_at_the_moment_it_names(evidence: ProviderEvidence) -> None:
    hold = sign_in_hold("claude", evidence, NOW)
    if hold is not None:
        assert hold.until is not None and hold.until > NOW
        assert sign_in_hold("claude", evidence, hold.until) is None
