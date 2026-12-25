import shutil
from pathlib import Path
from uuid import uuid4

import pytest

from demo.fakes import NOW, FakeExecutionNode
from nightdokk.adapters.sqlite.database import Database, migration_directories, migration_files
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.runs import RunService
from nightdokk.core.models import LaunchFailedReason, Session
from nightdokk.core.ports import ContainerSpec, UnknownProviderError
from nightdokk.core.runs import WorkflowRun
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, create_session
from test_orchestrator_runner import RETRY_PIPELINE, TWO_STEP_PIPELINE, start_direct_run


class BrokenStartNode(FakeExecutionNode):
    def start_container(self, spec: ContainerSpec) -> str:
        raise RuntimeError("podman refused the container")


def _workflow(db: Database) -> WorkflowRun:
    service = RunService(
        SqliteRunRepository(db),
        SqliteSessionRepository(db),
        SqliteTokenUsageRepository(db),
        NodeWatch(FakeExecutionNode()),
    )
    (run,) = [run for run in service.list_runs(50) if isinstance(run, WorkflowRun)]
    return run


def test_a_step_with_an_unknown_provider_fails_the_run_with_the_error(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    pipeline = RETRY_PIPELINE.replace("provider: codex", "provider: claude")

    with pytest.raises(UnknownProviderError):
        start_direct_run(lifecycle[0], stored_session, FakeExecutionNode(), pipeline)

    run = _workflow(stored_session[0])
    assert run.state == SessionState.FAILED
    assert run.session_ids == ()
    assert run.reason == LaunchFailedReason(
        step_id="fix_loop", error="No provider is configured as 'claude'"
    )


def test_a_full_disk_fails_the_run_and_stores_no_step(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    execution.disk_full = True

    with pytest.raises(OSError, match="disk full"):
        start_direct_run(lifecycle[0], stored_session, execution, RETRY_PIPELINE)

    run = _workflow(stored_session[0])
    assert run.session_ids == ()
    assert run.reason == LaunchFailedReason(step_id="fix_loop", error="disk full")


def test_a_container_that_does_not_start_fails_both_the_step_and_the_run(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    with pytest.raises(RuntimeError, match="podman refused"):
        start_direct_run(lifecycle[0], stored_session, BrokenStartNode(), RETRY_PIPELINE)

    run = _workflow(stored_session[0])
    (step_id,) = run.session_ids
    step = SqliteSessionRepository(stored_session[0]).get_session(step_id)
    assert (step.state, step.error_message) == (SessionState.FAILED, "podman refused the container")
    assert run.reason == LaunchFailedReason(
        step_id="fix_loop", error="podman refused the container"
    )


def test_a_later_step_that_cannot_launch_fails_the_run_at_that_step(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = FakeExecutionNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, TWO_STEP_PIPELINE)
    direct.finish_first(execution)
    execution.disk_full = True

    with pytest.raises(OSError, match="disk full"):
        direct.runner.tick()

    run = _workflow(stored_session[0])
    assert run.state == SessionState.FAILED
    assert len(run.session_ids) == 1
    assert run.reason == LaunchFailedReason(step_id="verify", error="disk full")


def test_a_run_that_failed_before_failures_were_stored_has_no_reason(tmp_path: Path) -> None:
    before = tmp_path / "before"
    before.mkdir()
    for migration in migration_files(migration_directories()):
        if not migration.name.endswith(("_orchestrator_run_failure.sql", "_run_source_ref.sql")):
            shutil.copy(migration, before)
    db = Database(tmp_path / "old.db")
    db.migrate((before,))
    seed = create_session(db, tmp_path)
    with db.write() as conn:
        conn.execute(
            """INSERT INTO orchestrator_runs (id, project_id, node_id, snapshot_id, name,
                   current_step_id, state, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'legacy', 'build', 'failed', ?, ?)""",
            (
                str(uuid4()),
                str(seed.project_id),
                str(seed.node_id),
                str(seed.snapshot_id),
                NOW.isoformat(),
                NOW.isoformat(),
            ),
        )

    assert db.migrate() == [
        "202612211200_orchestrator_run_failure.sql",
        "202612221400_run_source_ref.sql",
    ]
    run = _workflow(db)

    assert (run.title, run.state, run.reason) == ("legacy", SessionState.FAILED, None)
