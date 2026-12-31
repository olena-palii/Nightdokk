from datetime import UTC, datetime
from uuid import UUID

import pytest
from hypothesis import strategies as st
from hypothesis.stateful import RuleBasedStateMachine, invariant, precondition, rule
from pydantic import ValidationError

from nightdokk.core.models import BranchFetchDone, PausedLimitInfo, Session
from nightdokk.core.state_machine import (
    TERMINAL_STATES,
    InvalidTransitionError,
    SessionState,
    transition,
)

LIFECYCLE: dict[str, set[str]] = {
    "queued": {"provisioning", "cancelled"},
    "provisioning": {"running", "failed", "cancelled"},
    "running": {
        "waiting_input",
        "paused_limit",
        "paused_user",
        "completed",
        "failed",
        "cancelled",
    },
    "waiting_input": {"running", "paused_user", "cancelled", "failed"},
    "paused_limit": {"running", "paused_user", "cancelled", "failed"},
    "paused_user": {"running", "cancelled"},
    "completed": set(),
    "failed": set(),
    "cancelled": set(),
}
NOW = datetime(2026, 12, 11, 12, 0, 0, tzinfo=UTC)
ID = UUID(int=1)


class SessionLifecycle(RuleBasedStateMachine):
    def __init__(self) -> None:
        super().__init__()
        self.session = Session(
            id=ID,
            node_id=ID,
            project_id=ID,
            snapshot_id=ID,
            title="Lifecycle",
            provider="codex",
            agent="coder",
            mode="autonomous",
            state=SessionState.QUEUED,
            source_ref="main",
            branch_name=f"nightdokk/{ID}",
            created_at=NOW,
            updated_at=NOW,
        )

    def _enter(self, target: SessionState) -> None:
        state = transition(self.session.state, target)
        paused = PausedLimitInfo(resume_at=NOW) if state == SessionState.PAUSED_LIMIT else None
        self.session = self.session.validated_copy(state=state, paused_limit=paused)

    @precondition(lambda self: bool(LIFECYCLE[self.session.state]))
    @rule(data=st.data())
    def take_an_allowed_step(self, data: st.DataObject) -> None:
        target = SessionState(data.draw(st.sampled_from(sorted(LIFECYCLE[self.session.state]))))
        self._enter(target)
        assert self.session.state == target

    @rule(wanted=st.sampled_from(SessionState))
    def reject_a_forbidden_step(self, wanted: SessionState) -> None:
        if wanted in LIFECYCLE[self.session.state]:
            return
        before = self.session
        with pytest.raises(InvalidTransitionError):
            transition(before.state, wanted)
        if wanted != before.state:
            with pytest.raises(InvalidTransitionError):
                before.validated_copy(state=wanted)
        assert self.session is before

    @rule()
    def record_the_fetched_branch(self) -> None:
        fetch = BranchFetchDone(kind="fetched", at=NOW)
        if LIFECYCLE[self.session.state]:
            with pytest.raises(ValidationError, match="the session is over"):
                self.session.validated_copy(branch_fetch=fetch)
        else:
            self.session = self.session.validated_copy(branch_fetch=fetch)

    @invariant()
    def final_states_are_the_ones_without_a_next_step(self) -> None:
        assert (self.session.state in TERMINAL_STATES) == (not LIFECYCLE[self.session.state])


TestSessionLifecycle = SessionLifecycle.TestCase
