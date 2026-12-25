from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, datetime
from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.approvals import (
    ApprovalNotAppliedError,
    ApprovalNotCurrentError,
    open_approval,
    require_moved,
    require_open_approval,
)
from nightdokk.core.models import OrchestratorLink, OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.state_machine import SessionState

NOW = datetime(2026, 12, 11, 12, 0, 0, tzinfo=UTC)
RUN = UUID(int=1)
OWNER = UUID(int=2)

states = st.sampled_from(OrchestratorRunState)
attempts = st.lists(st.sampled_from(["plan", "implement"]), max_size=5)


def _run(state: OrchestratorRunState) -> OrchestratorRun:
    return OrchestratorRun(
        id=RUN,
        project_id=OWNER,
        node_id=OWNER,
        snapshot_id=OWNER,
        name="run",
        current_step_id="plan",
        state=state,
        created_at=NOW,
        updated_at=NOW,
    )


def _sessions(steps: list[str]) -> list[Session]:
    return [
        Session(
            id=UUID(int=100 + number),
            node_id=OWNER,
            project_id=OWNER,
            snapshot_id=OWNER,
            orchestrator=OrchestratorLink(run_id=RUN, step_id=step),
            title=step,
            provider="codex",
            agent="coder",
            mode="autonomous",
            state=SessionState.COMPLETED,
            source_ref="main",
            branch_name=f"nightdokk/{RUN}",
            created_at=NOW,
            updated_at=NOW,
        )
        for number, step in enumerate(steps)
    ]


def _accepts(check: Callable[[], None]) -> bool:
    with suppress(ValueError):
        check()
        return True
    return False


@given(states, attempts)
def test_only_the_latest_attempt_of_a_waiting_run_can_be_approved(
    state: OrchestratorRunState, steps: list[str]
) -> None:
    run, sessions = _run(state), _sessions(steps)
    named = [session.id for session in sessions] + [UUID(int=999)]

    accepted = [
        name
        for name in named
        if _accepts(lambda name=name: require_open_approval(run, sessions, name))
    ]

    waits = state == OrchestratorRunState.WAITING_INPUT and len(steps) > 0
    assert accepted == ([UUID(int=99 + len(steps))] if waits else [])
    shown = open_approval(run, sessions)
    assert ([] if shown is None else [shown.session_id]) == accepted


def test_a_refusal_says_whether_the_run_waits_for_something_else() -> None:
    sessions = _sessions(["plan", "plan"])

    with pytest.raises(ApprovalNotCurrentError, match="another step"):
        require_open_approval(_run(OrchestratorRunState.WAITING_INPUT), sessions, sessions[0].id)
    with pytest.raises(ValueError, match="not waiting for approval"):
        require_open_approval(_run(OrchestratorRunState.RUNNING), sessions, sessions[1].id)


@given(states)
def test_an_approved_run_that_still_waits_is_reported(state: OrchestratorRunState) -> None:
    if state == OrchestratorRunState.WAITING_INPUT:
        with pytest.raises(ApprovalNotAppliedError):
            require_moved(_run(state))
    else:
        require_moved(_run(state))
