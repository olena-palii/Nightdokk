from hypothesis import given
from hypothesis import strategies as st

from nightdokk.features.installation.models import (
    CommandStatus,
    InstalledVersion,
    UpdateRecord,
    installation_of,
)

COMMITS = st.sampled_from(["a" * 40, "b" * 40])
PHASES = ["preparing", "ready", "claimed", "trying", "done", "failed", "already_running"]
RECORDS = st.builds(
    UpdateRecord,
    phase=st.sampled_from(PHASES) | st.text(max_size=8),
    to=st.none() | st.builds(InstalledVersion, commit=COMMITS),
    problem=st.none() | st.text(max_size=20),
)


STATUSES = st.builds(
    CommandStatus,
    update=st.none() | RECORDS,
    commandRuns=st.booleans(),
    supervised=st.booleans(),
    startAgain=st.none() | st.booleans(),
)


@given(STATUSES, st.none() | COMMITS)
def test_success_and_failure_are_never_mixed_up(status: CommandStatus, running: str | None) -> None:
    update = status.update
    shown = installation_of(status, running)

    if shown.phase in {"done", "already_running"}:
        assert update is not None
        assert update.to is not None
        assert update.to.commit == running
    if update is not None and update.phase == "failed":
        assert shown.phase == "failed"
    if shown.phase not in {"failed", "stuck"}:
        assert shown.problem is None
