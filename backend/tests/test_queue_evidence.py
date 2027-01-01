import sqlite3
from collections.abc import Callable, Generator
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID

import pytest

from demo.fakes import NOW
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.queue_evidence import SqliteQueueEvidence
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository
from nightdokk.core.models import LimitWindow, OrchestratorRunState
from nightdokk.core.queue_holds import ProviderEvidence, sign_in_hold
from test_queue_holds import OTHER, Line, line, parsed

__all__ = ["line"]

State = OrchestratorRunState


def _set_step(line: Line, run_id: UUID, state: str, at: datetime | None = None) -> None:
    session = line.direct.runs.step_sessions(run_id)[-1]
    moment = at and at.isoformat().replace("+00:00", "Z")
    failed = state == "failed"
    values = (state, moment, moment if failed else None, "sign_in" if failed else None)
    with line.database.write() as conn:
        conn.execute(
            "UPDATE sessions SET state = ?, started_at = ?, finished_at = ?, stop_kind = ?, "
            "question_id = NULL WHERE id = ?",
            (*values, str(session.id)),
        )


def _refuse(*_: object, **__: object) -> None:
    raise RuntimeError("Podman refused")


@pytest.mark.parametrize("problem", ["signed out", "unknown reset"])
def test_an_ending_that_is_saved_but_not_carried_out_holds_the_queue(
    line: Line, problem: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    waiting = line.start()
    with monkeypatch.context() as broken:
        broken.setattr(line.service.executor.containers, "stop_all", _refuse)
        line.print(line.working[0], "id", problem)
    line.print(line.working[1], "done")

    line.runner.tick()

    assert line.direct.runs.step_sessions(line.working[0])[-1].ending
    assert line.states([*line.working[:2], waiting]) == [
        State.RUNNING,
        State.COMPLETED,
        State.QUEUED,
    ]


def test_a_paused_run_that_fails_to_continue_still_holds_the_queue(
    line: Line, monkeypatch: pytest.MonkeyPatch
) -> None:
    waiting = line.start()
    line.print(line.working[0], "id", "quota")
    line.runner.tick()

    with monkeypatch.context() as broken:
        broken.setattr(line.node, "start_container", _refuse)
        line.after(minutes=6)
    assert line.states([line.working[0], waiting]) == [State.PAUSED_LIMIT, State.QUEUED]

    line.after(minutes=1)
    assert line.states([line.working[0], waiting]) == [State.RUNNING, State.QUEUED]


def test_a_new_run_finds_no_place_when_the_paused_runs_have_just_continued(line: Line) -> None:
    for run_id in line.working:
        line.print(run_id, "id", "quota")
    line.runner.tick()
    line.clock.offset = timedelta(minutes=6)
    line.limits.tick()

    waiting = line.start()

    assert line.states([*line.working, waiting]) == [State.PAUSED_LIMIT] * 3 + [State.QUEUED]


def test_the_time_that_a_try_needs_to_start_does_not_prove_the_sign_in(line: Line) -> None:
    first, second = line.start(), line.start()
    for run_id in line.working:
        line.print(run_id, "id", "signed out")
    line.after(hours=1)
    _set_step(line, first, "provisioning")

    line.clock.offset += timedelta(minutes=12)
    line.runner.tick()
    assert line.states([second]) == [State.QUEUED]

    _set_step(line, first, "running", line.clock.now())
    line.clock.offset += timedelta(minutes=9)
    line.runner.tick()
    assert line.states([second]) == [State.QUEUED]

    line.clock.offset += timedelta(minutes=1)
    line.runner.tick()
    assert line.states([second]) == [State.RUNNING]


def test_a_try_that_never_starts_does_not_hold_the_queue_for_ever(line: Line) -> None:
    first, second = line.start(), line.start()
    for run_id in line.working:
        line.print(run_id, "id", "signed out")
    line.after(hours=1)
    _set_step(line, first, "provisioning")

    line.clock.offset += timedelta(hours=1)
    line.runner.tick()

    assert line.states([second]) == [State.RUNNING]


def _sign_out(line: Line) -> None:
    for run_id in line.working:
        line.print(run_id, "id", "signed out")


def test_a_session_that_asked_still_proves_the_sign_in_after_your_answer(line: Line) -> None:
    waiting = [line.start() for _ in range(2)]
    _sign_out(line)
    line.after(hours=1)
    line.print(waiting[0], "id", "wait")
    _set_step(line, waiting[0], "running", line.clock.now())

    line.runner.tick()

    assert line.states([waiting[1]]) == [State.RUNNING]


@pytest.mark.parametrize(
    ("minutes", "printed", "proven"), [(10, "x", True), (9, "x", False), (1, "progress", True)]
)
def test_a_session_that_worked_still_proves_the_sign_in_after_it_fails(
    line: Line, minutes: int, printed: str, proven: bool
) -> None:
    tried = line.start()
    _sign_out(line)
    line.after(hours=1)
    line.clock.offset += timedelta(minutes=minutes)

    line.print(tried, "id", printed, "x" * 70)
    line.runner.tick()

    assert line.states([tried]) == [State.FAILED]
    evidence = SqliteQueueEvidence(line.database).of_provider("codex")
    assert evidence.worked_since is proven


def test_the_shown_moment_is_when_the_first_running_session_proves_the_sign_in(
    line: Line,
) -> None:
    now = line.clock.now()
    evidence = ProviderEvidence(
        signed_out_at=now - timedelta(minutes=6),
        running=(now - timedelta(minutes=5), now - timedelta(minutes=1)),
    )

    hold = sign_in_hold("codex", evidence, now)

    assert hold is not None and hold.until == now + timedelta(minutes=5)


def test_no_problem_is_shown_once_the_last_place_is_taken(line: Line) -> None:
    SqliteLimitRepository(line.database).upsert_limit(
        LimitWindow(
            provider="claude",
            account_id="default",
            window_kind="5h",
            remaining_pct=0.0,
            resets_at=NOW + timedelta(hours=1),
            source="provider_telemetry",
            updated_at=NOW,
        )
    )
    held, passing = line.start(parsed(OTHER)), line.start()
    line.print(line.working[0], "done")

    line.runner.tick()

    assert line.states([held, passing]) == [State.QUEUED, State.RUNNING]
    assert line.holds() == []


class InterruptedDatabase(Database):
    def __init__(self, path: Path, change: Callable[[], None], statement: int) -> None:
        super().__init__(path)
        self._left = statement
        self._change = change

    @contextmanager
    def connect(self) -> Generator[sqlite3.Connection]:
        with super().connect() as conn:
            conn.set_trace_callback(self._count)
            try:
                yield conn
            finally:
                conn.set_trace_callback(None)

    def _count(self, _statement: str) -> None:
        self._left -= 1
        if self._left == 0:
            self._change()


@pytest.mark.parametrize("statement", [1, 2, 3, 4])
def test_a_failure_saved_during_the_check_does_not_hide_the_sign_in_problem(
    line: Line, statement: int
) -> None:
    tried = line.start()
    for run_id in line.working:
        line.print(run_id, "id", "signed out")
    line.after(hours=1)
    assert line.states([tried]) == [State.RUNNING]
    line.clock.offset += timedelta(minutes=1)

    def fail() -> None:
        _set_step(line, tried, "failed", line.clock.now())

    with line.database.connect() as conn:
        path = Path(str(conn.execute("PRAGMA database_list").fetchone()["file"]))

    interrupted = InterruptedDatabase(path, fail, statement)
    evidence = SqliteQueueEvidence(interrupted).of_provider("codex")
    interrupted.close()

    assert sign_in_hold("codex", evidence, line.clock.now()) is not None
