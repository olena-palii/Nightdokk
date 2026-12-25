import hashlib
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError

from nightdokk.core.models import (
    Artifact,
    ConfigSnapshot,
    DomainEvent,
    LimitWindow,
    LocalTransport,
    Node,
    OrchestratorLink,
    PausedLimitInfo,
    Project,
    ProjectTheme,
    RemoteAgentTransport,
    Session,
    TokenUsage,
    WorktreeInfo,
)
from nightdokk.core.state_machine import SessionState

NOW = datetime(2026, 12, 11, 12, 0, 0, tzinfo=UTC)
NAIVE_NOW = datetime(2026, 12, 11, 12, 0, 0)


def _make_session(
    *,
    state: SessionState = SessionState.RUNNING,
    paused_limit: PausedLimitInfo | None = None,
    branch_name: str | None = None,
) -> Session:
    session_id = uuid4()
    return Session(
        id=session_id,
        node_id=uuid4(),
        project_id=uuid4(),
        snapshot_id=uuid4(),
        title="Test session",
        provider="claude",
        agent="coder",
        mode="autonomous",
        state=state,
        paused_limit=paused_limit,
        source_ref="main",
        branch_name=branch_name if branch_name is not None else f"nightdokk/{session_id}",
        created_at=NOW,
        updated_at=NOW,
    )


def test_valid_construction_of_all_domain_models() -> None:
    node = Node(
        id=uuid4(),
        name="local-podman",
        transport=LocalTransport(),
        capabilities=frozenset({"cpu", "xvfb"}),
        status="online",
        last_heartbeat_at=NOW,
        created_at=NOW,
    )
    remote_node = Node(
        id=uuid4(),
        name="gpu-box",
        transport=RemoteAgentTransport(endpoint="https://node.internal:8443"),
        capabilities=frozenset({"cpu", "gpu"}),
        status="degraded",
        created_at=NOW,
    )
    assert node.transport.kind == "local"
    assert remote_node.transport.kind == "remote_agent"

    project = Project(
        id=uuid4(),
        name="nightdokk",
        repo_path=Path("/tmp/repo"),
        worktrees_root=Path("/tmp/worktrees"),
        default_branch="main",
        theme=ProjectTheme(accent_color="#3B82F6", background_style="tint", badge_icon="cpu"),
        created_at=NOW,
    )
    assert project.name == "nightdokk"

    payload = '{"provider":"claude"}'
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    snapshot = ConfigSnapshot(
        id=uuid4(),
        kind="session",
        sha256=digest,
        payload_json=payload,
        created_at=NOW,
    )
    assert snapshot.sha256 == digest

    session_id = uuid4()
    session = Session(
        id=session_id,
        node_id=node.id,
        project_id=project.id,
        snapshot_id=snapshot.id,
        orchestrator=OrchestratorLink(run_id=uuid4(), step_id="plan"),
        title="Implement models",
        provider="claude",
        agent="coder",
        mode="autonomous",
        state=SessionState.PAUSED_LIMIT,
        paused_limit=PausedLimitInfo(resume_at=NOW),
        source_ref="main",
        branch_name=f"nightdokk/{session_id}",
        created_at=NOW,
        updated_at=NOW,
    )
    assert session.paused_limit is not None

    event = DomainEvent(
        id=1,
        session_id=session_id,
        kind="state_changed",
        payload_json='{"to":"paused_limit"}',
        created_at=NOW,
    )
    assert event.id == 1

    usage = TokenUsage(
        id=1,
        session_id=session_id,
        provider="claude",
        account_id="default",
        model="claude-sonnet",
        input_tokens=100,
        output_tokens=50,
        cache_read_tokens=20,
        cache_write_tokens=10,
        recorded_at=NOW,
    )
    assert usage.input_tokens == 100

    limit_window = LimitWindow(
        provider="claude",
        account_id="default",
        window_kind="5h",
        remaining_pct=None,
        resets_at=None,
        source="provider_telemetry",
        updated_at=NOW,
    )
    assert limit_window.remaining_pct is None

    artifact = Artifact(
        id=uuid4(),
        session_id=session_id,
        direction="agent_output",
        relative_path="reports/summary.md",
        mime_type="text/markdown",
        size_bytes=512,
        created_at=NOW,
    )
    assert artifact.relative_path == "reports/summary.md"

    worktree = WorktreeInfo(
        path=Path("/tmp/repo"),
        branch="main",
        head_sha="a" * 40,
        is_dirty=False,
    )
    assert worktree.branch == "main"


def test_remote_transport_requires_endpoint() -> None:
    with pytest.raises(ValidationError):
        RemoteAgentTransport.model_validate({})

    with pytest.raises(ValidationError):
        RemoteAgentTransport.model_validate({"kind": "remote_agent"})

    with pytest.raises(ValidationError):
        Node.model_validate(
            {
                "id": uuid4(),
                "name": "remote",
                "transport": {"kind": "remote_agent"},
                "capabilities": frozenset({"cpu"}),
                "status": "online",
                "created_at": NOW,
            }
        )


def test_node_capabilities_must_include_cpu() -> None:
    with pytest.raises(ValidationError):
        Node(
            id=uuid4(),
            name="gpu-only",
            transport=LocalTransport(),
            capabilities=frozenset({"gpu"}),
            status="online",
            created_at=NOW,
        )


def test_limit_window_bounds_and_rate_limit_signal() -> None:
    signal = LimitWindow(
        provider="claude",
        account_id="default",
        window_kind="5h",
        remaining_pct=0.0,
        source="rate_limit_signal",
        updated_at=NOW,
    )
    assert signal.remaining_pct == 0.0

    with pytest.raises(ValidationError):
        LimitWindow(
            provider="claude",
            account_id="default",
            window_kind="5h",
            remaining_pct=100.01,
            source="provider_telemetry",
            updated_at=NOW,
        )

    with pytest.raises(ValidationError):
        LimitWindow(
            provider="claude",
            account_id="default",
            window_kind="7d",
            remaining_pct=-0.01,
            source="provider_telemetry",
            updated_at=NOW,
        )

    with pytest.raises(ValidationError):
        LimitWindow(
            provider="claude",
            account_id="default",
            window_kind="5h",
            remaining_pct=10.0,
            source="rate_limit_signal",
            updated_at=NOW,
        )

    with pytest.raises(ValidationError):
        LimitWindow(
            provider="claude",
            account_id="default",
            window_kind="5h",
            remaining_pct=None,
            source="rate_limit_signal",
            updated_at=NOW,
        )


def test_session_paused_limit_and_branch_invariants() -> None:
    with pytest.raises(ValidationError):
        _make_session(state=SessionState.PAUSED_LIMIT, paused_limit=None)

    with pytest.raises(ValidationError):
        _make_session(state=SessionState.RUNNING, paused_limit=PausedLimitInfo(resume_at=NOW))

    with pytest.raises(ValidationError):
        _make_session(branch_name="feature/wrong")


def test_config_snapshot_sha256_mismatch_rejected() -> None:
    with pytest.raises(ValidationError):
        ConfigSnapshot(
            id=uuid4(),
            kind="session",
            sha256="0" * 64,
            payload_json='{"provider":"claude"}',
            created_at=NOW,
        )


def test_naive_datetime_rejected() -> None:
    with pytest.raises(ValidationError):
        Project(
            id=uuid4(),
            name="naive",
            repo_path=Path("/tmp/repo"),
            created_at=NAIVE_NOW,
        )


def test_relative_paths_rejected() -> None:
    with pytest.raises(ValidationError):
        Project(
            id=uuid4(),
            name="relative",
            repo_path=Path("relative/repo"),
            created_at=NOW,
        )

    with pytest.raises(ValidationError):
        Project(
            id=uuid4(),
            name="relative-wt",
            repo_path=Path("/tmp/repo"),
            worktrees_root=Path("relative/wt"),
            created_at=NOW,
        )

    with pytest.raises(ValidationError):
        WorktreeInfo(
            path=Path("relative/wt"),
            branch="main",
            head_sha="a" * 40,
            is_dirty=False,
        )


def test_artifact_invalid_paths_rejected() -> None:
    for bad_path in ["", "/etc/passwd", "../secret.txt", "a/../b/file.png"]:
        with pytest.raises(ValidationError):
            Artifact(
                id=uuid4(),
                session_id=uuid4(),
                direction="agent_output",
                relative_path=bad_path,
                mime_type="text/plain",
                size_bytes=10,
                created_at=NOW,
            )


def test_domain_event_payload_size_limit() -> None:
    ok_event = DomainEvent(
        id=1,
        session_id=uuid4(),
        kind="tool_call",
        payload_json="x" * 8192,
        created_at=NOW,
    )
    assert len(ok_event.payload_json) == 8192

    with pytest.raises(ValidationError):
        DomainEvent(
            id=1,
            session_id=uuid4(),
            kind="tool_call",
            payload_json="x" * 8193,
            created_at=NOW,
        )

    with pytest.raises(ValidationError):
        DomainEvent(
            id=1,
            session_id=uuid4(),
            kind="tool_call",
            payload_json="é" * 4097,
            created_at=NOW,
        )


def test_models_are_frozen() -> None:
    project = Project(
        id=uuid4(),
        name="frozen-project",
        repo_path=Path("/tmp/repo"),
        created_at=NOW,
    )
    attr = "name"
    with pytest.raises(ValidationError):
        setattr(project, attr, "mutated")
