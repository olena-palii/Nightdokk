import hashlib
import logging
import sqlite3
from uuid import UUID, uuid4

import pytest

from nightdokk.adapters.sqlite.catalog import SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.app.run_profiles import ProfileUnreadableError, read_profile
from nightdokk.core.models import ConfigSnapshot, OrchestratorRunState, Session
from nightdokk.core.runs import build_runs
from support import Lifecycle
from test_orchestrator_runner import (
    DirectRun,
    LoggingNode,
    git,
    start_direct_run,
)

NO_STEPS = '{"version": 1, "name": "build", "steps": []}'
PROFILES = "UPDATE config_snapshots SET payload_json = "
WORKFLOW = " WHERE kind = 'orchestrator'"
DAMAGE = {
    "changed": (f"{PROFILES}'{{}}'", "sha256 does not match payload_json digest"),
    "against today's rules": (
        f"{PROFILES}'{NO_STEPS}', sha256 = '{hashlib.sha256(NO_STEPS.encode()).hexdigest()}'",
        "The workflow has no step 'implement'",
    ),
    "not text": (f"{PROFILES}CAST(x'7bff' AS TEXT)", "can't decode byte 0xff"),
}


def _damage(database: Database, statement: str) -> None:
    with database.write() as conn:
        conn.execute(statement + WORKFLOW)


@pytest.fixture
def started(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> tuple[DirectRun, LoggingNode, Database]:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    return direct, execution, stored_session[0]


def _state(direct: DirectRun) -> OrchestratorRunState:
    return direct.runs.get_run(direct.run.id).state


@pytest.mark.parametrize("damage", DAMAGE.values(), ids=DAMAGE)
@pytest.mark.parametrize("line", ["done", "failure"])
def test_a_run_whose_profile_cannot_be_read_after_the_work_fails_with_the_reason(
    started: tuple[DirectRun, LoggingNode, Database],
    caplog: pytest.LogCaptureFixture,
    line: str,
    damage: tuple[str, str],
) -> None:
    statement, error = damage
    direct, execution, database = started
    workspace = execution.launched[0].workspace
    git(workspace, "commit", "--allow-empty", "-m", "first step")
    execution.lines = [line]
    direct.service.consume_logs(direct.first().id)
    _damage(database, statement)

    with caplog.at_level(logging.ERROR):
        direct.runner.tick()
        direct.runner.tick()

    (run,) = build_runs(SqliteRunRepository(database).get_run_records(direct.run.id))
    assert run.state.value == "failed"
    assert run.reason is not None
    reason = run.reason.model_dump()
    assert reason["kind"] == "profile_unreadable"
    assert error in reason["error"]
    assert "\n" not in reason["error"]
    assert len(execution.launched) == 1
    fetch = direct.first().branch_fetch
    assert fetch is not None and fetch.kind == "fetched"
    assert caplog.records == []


def test_a_profile_that_is_not_stored_cannot_be_read(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, _, database = started
    with pytest.raises(ProfileUnreadableError, match="Config snapshot not found"):
        read_profile(
            SqliteSnapshotRepository(database), direct.run.validated_copy(snapshot_id=uuid4())
        )


def test_an_agent_that_still_works_is_left_alone_when_its_profile_cannot_be_read(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, database = started
    _damage(database, DAMAGE["changed"][0])

    direct.runner.tick()

    assert _state(direct) == OrchestratorRunState.RUNNING
    assert direct.first().state.value == "running"

    direct.finish_first(execution)
    direct.runner.tick()

    assert direct.first().state.value == "completed"
    assert _state(direct) == OrchestratorRunState.FAILED


def test_a_database_that_does_not_answer_is_asked_again(
    started: tuple[DirectRun, LoggingNode, Database],
) -> None:
    direct, execution, _ = started
    direct.finish_first(execution)

    def locked(_repository: SqliteSnapshotRepository, _snapshot_id: UUID) -> ConfigSnapshot:
        raise sqlite3.OperationalError("database is locked")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(SqliteSnapshotRepository, "get_snapshot", locked)
        direct.runner.tick()

    assert _state(direct) == OrchestratorRunState.RUNNING
    assert len(execution.launched) == 1

    direct.runner.tick()

    assert _state(direct) == OrchestratorRunState.COMPLETED
