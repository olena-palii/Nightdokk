from datetime import UTC

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.endings import Ending
from nightdokk.core.models import PausedLimitInfo, StopKind
from nightdokk.core.state_machine import SessionState

KINDS = {
    SessionState.WAITING_INPUT: "end",
    SessionState.COMPLETED: "end",
    SessionState.PAUSED_LIMIT: "pause",
    SessionState.FAILED: "failure",
}
PAUSES = st.builds(PausedLimitInfo, resume_at=st.datetimes(timezones=st.just(UTC)))
ENDINGS = st.builds(
    Ending,
    state=st.sampled_from(sorted(KINDS)),
    error=st.none() | st.text(),
    stop=st.none() | st.sampled_from(StopKind),
    paused=st.none() | PAUSES,
    question_id=st.none() | st.integers(min_value=1),
)


@given(ENDINGS)
def test_a_saved_ending_is_read_back_unchanged(ending: Ending) -> None:
    read = Ending.model_validate_json(ending.model_dump_json())

    assert read == ending
    assert read.kind == KINDS[ending.state]
