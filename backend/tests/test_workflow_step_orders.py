import sqlite3
from contextlib import suppress
from typing import Literal
from uuid import UUID

import pytest
from yaml import safe_load

from nightdokk.adapters.sqlite.catalog import SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.core.approvals import ApprovalNotCurrentError
from nightdokk.core.models import ConfigSnapshot, OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.orchestrator import parse_orchestrator_data
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, log_readers
from test_orchestrator_runner import DirectRun, LoggingNode, start_direct_run

GATED_PIPELINE = """\
version: 1
name: gated
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: plan
    agent: planner
    prompt: Plan it.
    human_gate: true
    on_success: implement
  - id: implement
    agent: coder
    prompt: Implement it.
    human_gate: true
    on_success: verify
  - id: verify
    agent: reviewer
    prompt: Verify it.
"""

type Moment = Literal["before", "after"]
RUN_WRITES = 5


class _BrokenOnce:
    def __init__(self, broken: int, moment: Moment) -> None:
        self.writes = 0
        self._broken = broken
        self._moment = moment
        self._update = SqliteOrchestratorRepository.update_run

    def replace_on(self, patch: pytest.MonkeyPatch) -> None:
        def update_run(runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
            self._write(runs, run)

        patch.setattr(SqliteOrchestratorRepository, "update_run", update_run)

    def _write(self, runs: SqliteOrchestratorRepository, run: OrchestratorRun) -> None:
        self.writes += 1
        breaks = self.writes == self._broken
        if breaks and self._moment == "before":
            raise OSError("disk full")
        self._update(runs, run)
        if breaks:
            raise OSError("cut off after the write")


def _steps(direct: DirectRun, run: OrchestratorRun) -> list[str]:
    links = [session.orchestrator for session in direct.runs.step_sessions(run.id)]
    return [link.step_id for link in links if link is not None]


def _newest_run(database: Database) -> UUID:
    with database.connect() as conn:
        row = conn.execute("SELECT id FROM orchestrator_runs ORDER BY rowid DESC").fetchone()
    return UUID(row[0])


def _finish_working_steps(service: SessionService) -> None:
    readers = log_readers(service)
    while readers:
        readers.pop()()


def _refuses_late_copies(direct: DirectRun, run_id: UUID, copies: set[UUID]) -> None:
    for copy in copies:
        with pytest.raises(ApprovalNotCurrentError):
            direct.runner.approve(run_id, copy)


@pytest.mark.parametrize("moment", ["before", "after"])
@pytest.mark.parametrize("broken", range(1, RUN_WRITES + 1))
def test_a_step_starts_once_and_only_after_the_step_you_saw_was_approved(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], broken: int, moment: Moment
) -> None:
    service, execution = lifecycle[0], LoggingNode()
    execution.checked, execution.lines = False, ["done"]
    direct = start_direct_run(service, stored_session, execution, GATED_PIPELINE)
    log_readers(service).clear()
    breaks = _BrokenOnce(broken, moment)
    approved: list[str | None] = []
    sent: list[UUID] = []
    spec = parse_orchestrator_data(safe_load(GATED_PIPELINE))

    with pytest.MonkeyPatch.context() as patch:
        breaks.replace_on(patch)
        with suppress(OSError):
            direct.runner.start(spec, direct.run.project_id, None)
        run = direct.runs.get_run(_newest_run(stored_session[0]))
        for _ in range(20):
            _finish_working_steps(service)
            run = direct.runs.get_run(run.id)
            with suppress(OSError):
                if run.state == OrchestratorRunState.WAITING_INPUT:
                    shown = direct.runs.step_sessions(run.id)[-1].id
                    _refuses_late_copies(direct, run.id, set(sent) - {shown})
                    approved.append(run.current_step_id)
                    sent.append(shown)
                    direct.runner.approve(run.id, shown)
                else:
                    direct.runner.tick()

    steps = _steps(direct, run)
    assert breaks.writes >= broken
    if run.state == OrchestratorRunState.FAILED:
        assert (broken, moment, steps) == (1, "before", [])
        return
    assert run.state == OrchestratorRunState.COMPLETED
    assert steps == ["plan", "implement", "verify"]
    assert set(approved) == {"plan", "implement"}
    assert len(set(sent)) == 2


def cut_off_before_the_first_step(direct: DirectRun, database: Database) -> UUID:
    spec = parse_orchestrator_data(safe_load(GATED_PIPELINE))
    with pytest.MonkeyPatch.context() as patch:
        _BrokenOnce(1, "after").replace_on(patch)
        with pytest.raises(OSError, match="cut off"):
            direct.runner.start(spec, direct.run.project_id, None)
    return _newest_run(database)


def test_a_first_step_that_was_cut_off_waits_for_podman(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED_PIPELINE)
    run_id = cut_off_before_the_first_step(direct, stored_session[0])

    execution.available = False
    direct.runner.tick()
    waiting = direct.runs.get_run(run_id)
    assert (waiting.state, _steps(direct, waiting)) == (OrchestratorRunState.RUNNING, [])

    execution.available = True
    direct.runner.tick()
    assert _steps(direct, waiting) == ["plan"]


@pytest.mark.parametrize("cut_off", [True, False])
def test_a_run_whose_profile_cannot_be_read_does_not_stop_the_others(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], cut_off: bool
) -> None:
    execution = LoggingNode()
    execution.checked = False
    execution.lines = ["done"]
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED_PIPELINE)
    unreadable = parse_orchestrator_data(safe_load(GATED_PIPELINE.replace("gated", "other", 1)))
    with pytest.MonkeyPatch.context() as patch, suppress(OSError):
        if cut_off:
            _BrokenOnce(1, "after").replace_on(patch)
        direct.runner.start(unreadable, direct.run.project_id, None)
    broken = direct.runs.get_run(_newest_run(stored_session[0]))
    spec = parse_orchestrator_data(safe_load(GATED_PIPELINE))
    later = direct.runner.start(spec, direct.run.project_id, None)
    _finish_working_steps(direct.service)
    get_snapshot = SqliteSnapshotRepository.get_snapshot

    def lose_one(snapshots: SqliteSnapshotRepository, snapshot_id: UUID) -> ConfigSnapshot:
        if snapshot_id == broken.snapshot_id:
            raise LookupError("no such profile")
        return get_snapshot(snapshots, snapshot_id)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(SqliteSnapshotRepository, "get_snapshot", lose_one)
        direct.runner.tick()

    assert direct.runs.get_run(later.id).state == OrchestratorRunState.WAITING_INPUT
    failed = direct.runs.get_run(broken.id)
    assert failed.state == OrchestratorRunState.FAILED
    assert failed.failure is not None
    assert failed.failure.kind == ("launch_failed" if cut_off else "profile_unreadable")


def test_a_step_that_the_database_does_not_save_as_running_fails_its_run(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED_PIPELINE)
    update = SqliteSessionRepository.update_session

    def refuse_to_run(sessions: SqliteSessionRepository, changed: Session) -> None:
        if changed.state is SessionState.RUNNING:
            raise sqlite3.OperationalError("database is locked")
        update(sessions, changed)

    spec = parse_orchestrator_data(safe_load(GATED_PIPELINE))
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(SqliteSessionRepository, "update_session", refuse_to_run)
        with pytest.raises(sqlite3.OperationalError):
            direct.runner.start(spec, direct.run.project_id, None)
    run_id = _newest_run(stored_session[0])

    assert [step.state for step in direct.runs.step_sessions(run_id)] == [SessionState.FAILED]
    assert execution.stopped == ["2"]
    direct.runner.tick()
    assert direct.runs.get_run(run_id).state == OrchestratorRunState.FAILED


def test_a_first_step_that_was_cut_off_waits_for_the_next_start_of_nightdokk(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED_PIPELINE)
    run_id = cut_off_before_the_first_step(direct, stored_session[0])
    direct.service.starts.stop(60)

    with pytest.raises(StoppingError):
        direct.runner.tick()

    waiting = direct.runs.get_run(run_id)
    assert (waiting.state, _steps(direct, waiting)) == (OrchestratorRunState.RUNNING, [])
