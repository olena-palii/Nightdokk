from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st

from demo.fakes import NOW
from nightdokk.core.models import OrchestratorLink, Session
from nightdokk.core.run_returns import (
    ChecksFailed,
    MentionRefused,
    RequestProblem,
    ReturnReason,
    TakenOver,
    in_one_line,
    reason_of,
    returns_in_a_row,
    run_return,
)
from nightdokk.core.state_machine import SessionState

RUN = UUID(int=1)
COMMITS = st.text(alphabet="0123456789abcdef", min_size=40, max_size=40)
REASONS: st.SearchStrategy[ReturnReason] = (
    st.builds(ChecksFailed, st.none() | COMMITS)
    | st.builds(MentionRefused, st.text())
    | st.builds(RequestProblem, st.none() | COMMITS, st.sampled_from(["conflict", "comments"]))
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


@given(REASONS, st.integers(min_value=1), st.booleans())
def test_a_return_keeps_its_source_and_what_was_wrong(
    reason: ReturnReason, number: int, new_agent: bool
) -> None:
    session = _session(OrchestratorLink(run_id=RUN, step_id="implement"))

    saved = run_return(reason, number, TakenOver(session, new_agent), NOW)

    assert (saved.run_id, saved.number, saved.session_id) == (RUN, number, session.id)
    assert saved.new_agent == new_agent
    assert reason_of(saved) == reason
    if isinstance(reason, ChecksFailed):
        assert (saved.source, saved.commit_sha, saved.report) == ("checks", reason.commit, None)
    elif isinstance(reason, RequestProblem):
        assert (saved.source, saved.commit_sha, saved.report) == (
            reason.source,
            reason.commit,
            None,
        )
    else:
        expected = ("forbidden_mention", None, reason.report)
        assert (saved.source, saved.commit_sha, saved.report) == expected


@given(st.none() | COMMITS, st.text(min_size=30))
def test_an_earlier_return_is_named_in_one_line_without_its_report(
    commit: str | None, report: str
) -> None:
    session = _session(OrchestratorLink(run_id=RUN, step_id="implement"))
    taken = TakenOver(session, new_agent=False)
    red = in_one_line(run_return(ChecksFailed(commit), 1, taken, NOW))
    refused = in_one_line(run_return(MentionRefused(report), 1, taken, NOW))

    assert "checks" in red
    assert commit is None or commit in red
    assert "had a secret or something" in refused
    assert len((red + refused).splitlines()) == 1


@given(REASONS)
def test_a_session_of_no_run_cannot_take_work_back(reason: ReturnReason) -> None:
    with pytest.raises(ValueError, match="Only the session of a run"):
        run_return(reason, 1, TakenOver(_session(None), new_agent=True), NOW)


@given(st.lists(REASONS, max_size=8), st.dictionaries(COMMITS, st.booleans()))
def test_rounds_count_again_after_comments_and_after_checks_that_passed(
    reasons: list[ReturnReason], checks: dict[str, bool]
) -> None:
    taken = TakenOver(_session(OrchestratorLink(run_id=RUN, step_id="implement")), new_agent=False)
    saved = [run_return(reason, number, taken, NOW) for number, reason in enumerate(reasons, 1)]

    count = returns_in_a_row(saved, checks)

    assert 0 <= count <= len(saved)
    assert all(each.source != "comments" for each in saved[len(saved) - count :])
    asked = run_return(RequestProblem(None, "comments"), 1, taken, NOW)
    assert returns_in_a_row([*saved, asked], checks) == 0
    failed = run_return(ChecksFailed("a" * 40), 1, taken, NOW)
    assert returns_in_a_row([*saved, failed], {**checks, "a" * 40: False}) == count + 1
    assert returns_in_a_row([*saved, failed], {"a" * 40: True}) == 0
