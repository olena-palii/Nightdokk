import hashlib
from datetime import UTC, datetime
from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from nightdokk.core.models import (
    Artifact,
    BranchFetchDone,
    ConfigSnapshot,
    DomainEvent,
    LimitWindow,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    PausedLimitInfo,
    Session,
    StepFailedReason,
)
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

NOW = datetime(2026, 12, 11, 12, 0, 0, tzinfo=UTC)
ID = UUID(int=1)


@given(pct=st.floats(allow_nan=False))
def test_limit_window_remaining_pct_property(pct: float) -> None:
    fields: dict[str, object] = {
        "provider": "claude",
        "account_id": "default",
        "window_kind": "5h",
        "remaining_pct": pct,
        "source": "provider_telemetry",
        "updated_at": NOW,
    }
    if 0.0 <= pct <= 100.0:
        assert LimitWindow.model_validate(fields).remaining_pct == pct
    else:
        with pytest.raises(ValidationError):
            LimitWindow.model_validate(fields)


@given(st.sampled_from(SessionState), st.booleans(), st.booleans())
def test_session_accepts_only_consistent_optional_fields(
    state: SessionState, paused: bool, fetched: bool
) -> None:
    fields: dict[str, object] = {
        "id": ID,
        "node_id": ID,
        "project_id": ID,
        "snapshot_id": ID,
        "title": "Session",
        "provider": "codex",
        "agent": "coder",
        "mode": "autonomous",
        "state": state,
        "paused_limit": PausedLimitInfo(resume_at=NOW) if paused else None,
        "branch_fetch": BranchFetchDone(kind="fetched", at=NOW) if fetched else None,
        "source_ref": "main",
        "branch_name": f"nightdokk/{ID}",
        "created_at": NOW,
        "updated_at": NOW,
    }
    valid = paused == (state == SessionState.PAUSED_LIMIT) and (
        not fetched or state in TERMINAL_STATES
    )
    if valid:
        assert Session.model_validate(fields).state == state
    else:
        with pytest.raises(ValidationError):
            Session.model_validate(fields)


@given(st.booleans(), st.sampled_from((1, 2, 3)))
def test_a_session_works_on_its_own_branch_or_its_runs(in_run: bool, owner: int) -> None:
    fields: dict[str, object] = {
        "id": ID,
        "node_id": ID,
        "project_id": ID,
        "snapshot_id": ID,
        "orchestrator": OrchestratorLink(run_id=UUID(int=2), step_id="step") if in_run else None,
        "title": "Session",
        "provider": "codex",
        "agent": "coder",
        "mode": "autonomous",
        "state": SessionState.QUEUED,
        "source_ref": "main",
        "branch_name": f"nightdokk/{UUID(int=owner)}",
        "created_at": NOW,
        "updated_at": NOW,
    }
    if owner == 1 or (in_run and owner == 2):
        assert Session.model_validate(fields).workspace_id == UUID(int=owner)
    else:
        with pytest.raises(ValidationError, match="branch_name"):
            Session.model_validate(fields)


@given(st.booleans(), st.lists(st.sampled_from(("a", ".", "..", "b c")), min_size=1, max_size=5))
def test_artifact_path_stays_inside_its_folder(absolute: bool, parts: list[str]) -> None:
    path = ("/" if absolute else "") + "/".join(parts)
    fields: dict[str, object] = {
        "id": ID,
        "session_id": ID,
        "direction": "agent_output",
        "relative_path": path,
        "mime_type": "text/plain",
        "size_bytes": 0,
        "created_at": NOW,
    }
    if absolute or ".." in parts:
        with pytest.raises(ValidationError):
            Artifact.model_validate(fields)
    else:
        assert Artifact.model_validate(fields).relative_path == path


@given(st.sampled_from(("x", "é", "€", "🙂")), st.integers(min_value=0, max_value=8300))
def test_event_payload_limit_counts_utf8_bytes(char: str, length: int) -> None:
    fields: dict[str, object] = {
        "id": 1,
        "session_id": ID,
        "kind": "tool_call",
        "payload_json": char * length,
        "created_at": NOW,
    }
    if len(char.encode()) * length <= 8192:
        assert DomainEvent.model_validate(fields).payload_json == char * length
    else:
        with pytest.raises(ValidationError, match="8192"):
            DomainEvent.model_validate(fields)


@given(st.text(), st.text())
def test_snapshot_digest_must_match_its_payload(payload: str, other: str) -> None:
    fields: dict[str, object] = {
        "id": ID,
        "kind": "session",
        "sha256": hashlib.sha256(other.encode()).hexdigest(),
        "payload_json": payload,
        "created_at": NOW,
    }
    if payload == other:
        assert ConfigSnapshot.model_validate(fields).payload_json == payload
    else:
        with pytest.raises(ValidationError, match="sha256"):
            ConfigSnapshot.model_validate(fields)


@given(st.sampled_from(OrchestratorRunState), st.booleans())
def test_a_workflow_run_keeps_a_failure_only_when_it_failed_or_was_cancelled_after(
    state: OrchestratorRunState, failed: bool
) -> None:
    fields: dict[str, object] = {
        "id": ID,
        "project_id": ID,
        "node_id": ID,
        "snapshot_id": ID,
        "name": "Workflow",
        "current_step_id": "step",
        "state": state,
        "failure": StepFailedReason(step_id="step") if failed else None,
        "created_at": NOW,
        "updated_at": NOW,
    }
    if failed and state not in {"failed", "cancelled"}:
        with pytest.raises(ValidationError, match="only be set when the run failed"):
            OrchestratorRun.model_validate(fields)
    else:
        assert OrchestratorRun.model_validate(fields).failure == fields["failure"]
