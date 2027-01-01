from datetime import UTC, datetime, timedelta
from uuid import UUID

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import LimitWindow, PausedLimitInfo, Recovery, Session
from nightdokk.core.queue_holds import limit_hold
from nightdokk.core.state_machine import SessionState

NOW = datetime(2026, 12, 11, tzinfo=UTC)
MARGIN = timedelta(minutes=1)

moments = st.integers(-3000, 3000).map(lambda minutes: NOW + timedelta(minutes=minutes))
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


def _session(
    provider: str, reset: datetime | None, next_try: datetime | None, resume_at: datetime | None
) -> Session:
    return Session(
        id=UUID(int=1),
        node_id=UUID(int=2),
        project_id=UUID(int=3),
        snapshot_id=UUID(int=4),
        title="Work",
        provider=provider,
        agent="coder",
        mode="autonomous",
        state=SessionState.PAUSED_LIMIT if resume_at else SessionState.RUNNING,
        source_ref="main",
        branch_name=f"nightdokk/{UUID(int=1)}",
        paused_limit=PausedLimitInfo(resume_at=resume_at) if resume_at else None,
        recovery=Recovery(limit_reset=reset, next_limit_try=next_try),
        created_at=NOW,
        updated_at=NOW,
    )


sessions = st.lists(
    st.builds(
        _session,
        st.sampled_from(["claude", "codex"]),
        st.none() | moments,
        st.none() | moments,
        st.none() | moments,
    ),
    max_size=3,
)


@given(windows, sessions)
def test_a_limit_holds_until_its_last_reset_and_then_until_the_due_runs_have_continued(
    windows: list[LimitWindow], sessions: list[Session]
) -> None:
    used_up = [
        window.resets_at
        for window in windows
        if (window.provider, window.remaining_pct) == ("claude", 0.0) and window.resets_at
    ]
    limited = [
        (end, session.paused_limit)
        for session in sessions
        for end in (session.recovery.limit_reset, session.recovery.next_limit_try)
        if session.provider == "claude" and end
    ]
    last = max([*used_up, *(end for end, _ in limited)], default=None)
    hold = limit_hold("claude", windows, sessions, NOW)
    if last is not None and last + MARGIN > NOW:
        assert hold is not None and hold.until == last + MARGIN
    elif any(paused and paused.resume_at <= NOW for _, paused in limited):
        assert hold is not None and hold.until is None
    else:
        assert hold is None


@given(windows, sessions)
def test_sessions_and_windows_of_another_provider_never_matter(
    windows: list[LimitWindow], sessions: list[Session]
) -> None:
    own_windows = [window for window in windows if window.provider == "claude"]
    own_sessions = [session for session in sessions if session.provider == "claude"]
    expected = limit_hold("claude", own_windows, own_sessions, NOW)
    assert limit_hold("claude", windows, sessions, NOW) == expected
