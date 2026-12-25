from contextlib import suppress
from typing import Literal
from uuid import UUID

import pytest
from yaml import safe_load

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.orchestrator import parse_orchestrator_data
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
                    approved.append(run.current_step_id)
                    direct.runner.approve(run.id)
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


def test_a_first_step_that_was_cut_off_waits_for_podman(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED_PIPELINE)
    spec = parse_orchestrator_data(safe_load(GATED_PIPELINE))
    with pytest.MonkeyPatch.context() as patch:
        _BrokenOnce(1, "after").replace_on(patch)
        with pytest.raises(OSError, match="cut off"):
            direct.runner.start(spec, direct.run.project_id, None)
    run_id = _newest_run(stored_session[0])

    execution.available = False
    direct.runner.tick()
    waiting = direct.runs.get_run(run_id)
    assert (waiting.state, _steps(direct, waiting)) == (OrchestratorRunState.RUNNING, [])

    execution.available = True
    direct.runner.tick()
    assert _steps(direct, waiting) == ["plan"]
