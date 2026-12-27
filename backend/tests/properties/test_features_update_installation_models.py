from hypothesis import given
from hypothesis import strategies as st

from nightdokk.features.update_installation.models import (
    CommandStatus,
    UpdateRecord,
    installation_of,
)

COMMITS = st.sampled_from(["a" * 40, "b" * 40])
KNOWN = ["preparing", "ready", "claimed", "trying", "done", "failed", "already_running"]


@st.composite
def _statuses(draw: st.DrawFn) -> CommandStatus:
    record = {
        "id": "one",
        "phase": draw(st.sampled_from(KNOWN) | st.text(max_size=8)),
        "to": draw(st.none() | COMMITS.map(lambda commit: {"commit": commit})),
        "problem": draw(st.none() | st.text(max_size=20)),
    }
    update = draw(st.just(None) | st.just(UpdateRecord.model_validate(record)))
    return CommandStatus(supervised=draw(st.booleans()), update=update)


@given(_statuses(), st.none() | COMMITS, st.floats(0, 1000))
def test_what_the_page_shows_never_promises_too_much(
    status: CommandStatus, running: str | None, seconds: float
) -> None:
    shown = installation_of(status, running, seconds)
    update = status.update
    if shown.phase == "done":
        assert update is not None
        assert update.to is not None
        assert update.to.commit == running
    if shown.phase == "switching":
        assert status.supervised
        assert seconds < 90
    if shown.phase == "switching":
        assert update is not None
        assert (shown.problem is not None) == bool(update.problem)
    else:
        assert (shown.problem is not None) == (shown.phase in {"stuck", "failed"})
