from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st

from demo.fakes import NOW
from nightdokk.core.models import OrchestratorLink, Session
from nightdokk.core.run_returns import ChecksFailed, MentionRefused, ReturnReason, run_return
from nightdokk.core.state_machine import SessionState

RUN = UUID(int=1)
COMMITS = st.text(alphabet="0123456789abcdef", min_size=40, max_size=40)
REASONS: st.SearchStrategy[ReturnReason] = st.builds(ChecksFailed, COMMITS) | st.builds(
    MentionRefused, st.text()
)


def _session(link: OrchestratorLink | None) -> Session:
    return Session(
        id=RUN,
        node_id=RUN,
        project_id=RUN,
        snapshot_id=RUN,
        orchestrator=link,
        title="work",
        provider="codex",
        agent="coder",
        mode="autonomous",
        state=SessionState.QUEUED,
        source_ref="main",
        branch_name=f"nightdokk/{RUN}",
        created_at=NOW,
        updated_at=NOW,
    )


@given(REASONS, st.integers(min_value=1))
def test_a_return_keeps_its_source_and_what_was_wrong(reason: ReturnReason, number: int) -> None:
    session = _session(OrchestratorLink(run_id=RUN, step_id="implement"))

    saved = run_return(reason, number, session)

    assert (saved.run_id, saved.number, saved.session_id) == (RUN, number, session.id)
    if isinstance(reason, ChecksFailed):
        assert (saved.source, saved.commit_sha, saved.report) == ("checks", reason.commit, None)
    else:
        expected = ("forbidden_mention", None, reason.report)
        assert (saved.source, saved.commit_sha, saved.report) == expected


@given(REASONS)
def test_a_session_of_no_run_cannot_take_work_back(reason: ReturnReason) -> None:
    with pytest.raises(ValueError, match="Only the session of a run"):
        run_return(reason, 1, _session(None))
