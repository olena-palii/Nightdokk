import sqlite3
from typing import Literal
from uuid import UUID, uuid4

import pytest

from demo.fakes import NOW
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.core.models import (
    BranchFetch,
    BranchFetchDone,
    BranchFetchRefused,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    Session,
)
from nightdokk.core.run_returns import RunReturn
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, session_like
from test_orchestrator_runner import LoggingNode, start_direct_run

HEAD = "a" * 40
MIGRATIONS = ["202701011300_run_returns.sql", "202701012000_returns_with_a_new_agent.sql"]
GREEN = BranchFetchDone(kind="fetched", at=NOW, head=HEAD)
REFUSED = BranchFetchRefused(at=NOW, report="a name")


def _returns(database: Database) -> list[tuple[object, ...]]:
    with database.connect() as conn:
        rows = conn.execute(
            "SELECT run_id, number, source, commit_sha, report, session_id FROM run_returns "
            "ORDER BY run_id, number"
        ).fetchall()
    return [tuple(row) for row in rows]


@pytest.mark.parametrize("moment", ["run", "return before", "return after", "container"])
def test_a_return_that_is_cut_off_is_counted_once_and_starts_one_agent(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    moment: Literal["run", "return before", "return after", "container"],
) -> None:
    database, execution = stored_session[0], LoggingNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    direct.finish_with_failed_checks(execution, database)
    add_return = SqliteOrchestratorRepository.add_return
    update_run = SqliteOrchestratorRepository.update_run

    def cut_off_return(runs: SqliteOrchestratorRepository, returned: RunReturn) -> None:
        if moment == "return after":
            add_return(runs, returned)
        raise sqlite3.OperationalError("cut off")

    def cut_off_run(runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
        update_run(runs, run)
        raise sqlite3.OperationalError("cut off")

    def cut_off_container(_: object) -> str:
        raise sqlite3.OperationalError("cut off")

    with pytest.MonkeyPatch.context() as patch:
        if moment == "run":
            patch.setattr(SqliteOrchestratorRepository, "update_run", cut_off_run)
        elif moment == "container":
            patch.setattr(execution, "start_container", cut_off_container)
        else:
            patch.setattr(SqliteOrchestratorRepository, "add_return", cut_off_return)
        direct.runner.tick()
    for _ in range(3):
        direct.runner.tick()

    sessions = direct.runs.step_sessions(direct.run.id)
    assert len(sessions) == 2
    assert _returns(database) == [
        (str(direct.run.id), 1, "checks", _head(database), None, str(sessions[1].id))
    ]
    launched = 1 if moment == "container" else 2
    assert len(execution.launched) == launched


def _head(database: Database) -> str:
    with database.connect() as conn:
        return str(conn.execute("SELECT commit_sha FROM run_heads").fetchone()[0])


def test_the_upgrade_counts_the_returns_of_older_runs(
    stored_session: tuple[Database, Session],
) -> None:
    database, seed = stored_session
    sessions, runs = SqliteSessionRepository(database), SqliteOrchestratorRepository(database)

    def add_run(*attempts: tuple[str, SessionState, BranchFetch | None]) -> tuple[UUID, list[UUID]]:
        run_id = uuid4()
        runs.create_run(
            OrchestratorRun(
                id=run_id,
                project_id=seed.project_id,
                node_id=seed.node_id,
                snapshot_id=seed.snapshot_id,
                name="old",
                current_step_id="implement",
                state=OrchestratorRunState.RUNNING,
                created_at=NOW,
                updated_at=NOW,
            )
        )
        ids = [uuid4() for _ in attempts]
        for identifier, (step, state, fetch) in zip(ids, attempts, strict=True):
            link = OrchestratorLink(run_id=run_id, step_id=step)
            fields = {"orchestrator": link, "branch_name": f"nightdokk/{run_id}"}
            ended = {"state": state, "branch_fetch": fetch}
            sessions.create_session(session_like(seed, id=identifier, **fields, **ended))
        return run_id, ids

    done, failed, running = SessionState.COMPLETED, SessionState.FAILED, SessionState.RUNNING
    looped, attempts = add_run(
        ("implement", done, GREEN), ("implement", done, REFUSED), ("implement", running, None)
    )
    unfetched, later = add_run(
        ("implement", done, GREEN),
        ("implement", done, BranchFetchDone(kind="no_workspace", at=NOW)),
        ("implement", done, REFUSED),
        ("implement", running, None),
    )
    add_run(("implement", failed, GREEN), ("implement", running, None))
    add_run(("plan", done, GREEN), ("implement", done, GREEN))
    add_run()
    before = sessions.list_sessions()
    with database.write() as conn:
        conn.execute("DROP TABLE run_returns")
        conn.executemany("DELETE FROM schema_migrations WHERE name = ?", zip(MIGRATIONS))

    assert database.migrate() == MIGRATIONS

    expected = [
        (str(looped), 1, "checks", HEAD, None, str(attempts[1])),
        (str(looped), 2, "forbidden_mention", None, "a name", str(attempts[2])),
        (str(unfetched), 1, "checks", HEAD, None, str(later[1])),
        (str(unfetched), 2, "checks", HEAD, None, str(later[2])),
        (str(unfetched), 3, "forbidden_mention", None, "a name", str(later[3])),
    ]
    assert _returns(database) == sorted(expected, key=lambda row: row[:2])
    assert [each.new_agent for each in runs.list_returns(looped)] == [True, True]
    assert sessions.list_sessions() == before
