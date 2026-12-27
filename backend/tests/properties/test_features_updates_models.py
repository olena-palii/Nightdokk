from hypothesis import given
from hypothesis import strategies as st

from nightdokk.features.updates.models import InstalledVersion, UpdateRecord, installation_of

COMMITS = st.sampled_from(["a" * 40, "b" * 40])
PHASES = ["preparing", "ready", "claimed", "trying", "done", "failed", "already_running"]
RECORDS = st.builds(
    UpdateRecord,
    phase=st.sampled_from(PHASES) | st.text(max_size=8),
    to=st.none() | st.builds(InstalledVersion, commit=COMMITS),
    problem=st.none() | st.text(max_size=20),
)


@given(st.none() | RECORDS, st.none() | COMMITS)
def test_success_and_failure_are_never_mixed_up(
    update: UpdateRecord | None, running: str | None
) -> None:
    shown = installation_of(update, running)

    if shown.phase == "done":
        assert update is not None
        assert update.to is not None
        assert update.to.commit == running
    if update is not None and update.phase == "failed":
        assert shown.phase == "failed"
    if shown.phase != "failed":
        assert shown.problem is None
