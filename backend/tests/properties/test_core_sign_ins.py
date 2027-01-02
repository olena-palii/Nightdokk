from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import StopKind
from nightdokk.core.ports import (
    CompletedEvent,
    ErrorEvent,
    ProviderEvent,
    RateLimitEvent,
    RetryEvent,
    SessionIdEvent,
    StopEvent,
    ToolCallEvent,
    WaitingInputEvent,
    WarningEvent,
)
from nightdokk.core.sign_ins import SignIn, shown_sign_in

SIGN_OUT = StopEvent(StopKind.SIGN_IN, "Not logged in")
PROOFS: list[ProviderEvent] = [
    ToolCallEvent("Read"),
    WaitingInputEvent("Which?"),
    CompletedEvent(),
    RateLimitEvent(None),
]
SILENT: list[ProviderEvent] = [
    SessionIdEvent("id"),
    WarningEvent("shape"),
    ErrorEvent("broken"),
    RetryEvent("transient", "503"),
    StopEvent(StopKind.COST_LIMIT, "too much"),
]


@given(
    st.lists(st.sampled_from(SILENT)),
    st.none() | st.sampled_from([SIGN_OUT, *PROOFS]),
    st.lists(st.sampled_from([*SILENT, *PROOFS, SIGN_OUT])),
)
def test_the_first_event_that_says_something_decides(
    before: list[ProviderEvent], telling: ProviderEvent | None, after: list[ProviderEvent]
) -> None:
    if telling is None:
        assert shown_sign_in(before) is None
    else:
        assert shown_sign_in([*before, telling, *after]) is (telling is not SIGN_OUT)


@given(st.sampled_from([None, True, False]), st.integers(0, 5), st.integers(0, 5))
def test_a_try_needs_a_sign_in_after_the_agent_that_showed_the_sign_out(
    works: bool | None, shown_by: int, signed_in_at: int
) -> None:
    known = SignIn(provider="claude", works=works, shown_by=shown_by, signed_in_at=signed_in_at)
    assert known.may_try is (works is not False or signed_in_at > shown_by)
