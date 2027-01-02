from datetime import timedelta
from uuid import UUID, uuid4

import pytest

from demo.fakes import NOW
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.sessions import SqliteActionRepository, SqliteSessionRepository
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.stops import SessionArchivedError
from nightdokk.core.models import OrchestratorLink, OrchestratorRun, OrchestratorRunState, Session
from nightdokk.core.state_machine import SessionState
from support import (
    Lifecycle,
    archive_now,
    cancel_now,
    log_readers,
    open_question,
    run_jobs,
    session_like,
)
from test_orchestrator_runner import (
    GATED,
    DirectRun,
    LoggingNode,
    start_direct_run,
)

ENDED_AS = {
    "wait": SessionState.WAITING_INPUT,
    "quota": SessionState.PAUSED_LIMIT,
    "done": SessionState.COMPLETED,
    "x" * 70: SessionState.FAILED,
}


def _end(lifecycle: Lifecycle, line: str) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", f"{line}\n"]
    service.consume_logs(session.id)


@pytest.mark.parametrize(("line", "state"), ENDED_AS.items(), ids=ENDED_AS.values())
def test_an_archive_keeps_the_state_of_a_session_whose_agent_does_not_work(
    lifecycle: Lifecycle, line: str, state: SessionState
) -> None:
    service, session, _, clock, _ = lifecycle
    _end(lifecycle, line)
    clock.offset += timedelta(minutes=1)

    assert service.archive(session.id).archiving
    run_jobs(service)

    archived = service.get_session(session.id)
    assert (archived.state, archived.archived_at) == (state, clock.now())
    assert (archived.archiving, archived.question_id) == (False, None)


def test_an_archive_stops_a_working_agent_and_cancels_its_session(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    execution.running = True
    service.start(session, "hello")

    archived = archive_now(service, session.id)

    assert execution.stopped == ["1"]
    assert (archived.state, archived.archived_at) == (SessionState.CANCELLED, clock.now())


def test_an_archive_that_waits_for_its_container_takes_no_reply(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    _end(lifecycle, "wait")
    question = open_question(service, session.id)

    assert service.archive(session.id).archiving
    with pytest.raises(SessionArchivedError, match="The session is archived"):
        service.reply(session.id, question, "this file")

    assert len(execution.launched) == 1


def test_an_archive_that_waits_wins_over_a_container_that_is_missing(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    execution.running = True
    before = service.start(session, "hello")
    assert service.archive(session.id).archiving
    execution.removed.append("1")

    assert service.fail_missing_container(before).state is SessionState.RUNNING

    run_jobs(service)
    archived = service.get_session(session.id)
    assert archived.state is SessionState.CANCELLED
    assert archived.archived_at is not None


def test_a_second_archive_or_a_cancel_changes_nothing_while_the_archive_waits(
    lifecycle: Lifecycle,
) -> None:
    service, session, _, _, _ = lifecycle
    _end(lifecycle, "wait")
    waiting = service.archive(session.id)
    jobs = len(log_readers(service))

    assert service.archive(session.id) == waiting
    assert service.cancel(session.id) == waiting
    assert len(log_readers(service)) == jobs


def test_an_archived_session_refuses_everything_and_stays_as_it_is(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    _end(lifecycle, "wait")
    question = open_question(service, session.id)
    archived = archive_now(service, session.id)
    clock.offset += timedelta(hours=1)

    with pytest.raises(SessionArchivedError, match="The session is archived"):
        service.reply(session.id, question, "this file")
    with pytest.raises(SessionArchivedError, match="The session is archived"):
        service.cancel(session.id)
    assert service.archive(session.id) == archived

    assert service.get_session(session.id) == archived
    assert len(execution.launched) == 1


def test_a_cancel_leaves_the_log_and_the_archive_after_it_compresses_it(
    lifecycle: Lifecycle,
) -> None:
    service, session, _, _, _ = lifecycle
    _end(lifecycle, "wait")
    log = service.artifact_directory(session.id) / "stream.jsonl"
    compressed = log.with_name("stream.jsonl.gz")

    cancel_now(service, session.id)
    assert (log.exists(), compressed.exists()) == (True, False)

    assert archive_now(service, session.id).state is SessionState.CANCELLED
    assert (log.exists(), compressed.exists()) == (False, True)


def test_a_limit_does_not_bring_an_archived_session_back(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    _end(lifecycle, "quota")
    archived = archive_now(service, session.id)
    clock.offset += timedelta(hours=1)

    LimitScheduler(service, clock).tick()

    assert service.get_session(session.id) == archived
    assert len(execution.launched) == 1


def test_the_timer_reads_a_paused_session_only_until_it_is_closed(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, _, _, _ = lifecycle
    sessions = SqliteSessionRepository(stored_session[0])
    assert sessions.list_resumable_sessions() == []
    _end(lifecycle, "quota")
    assert sessions.list_resumable_sessions() == [service.get_session(session.id)]

    assert service.archive(session.id).archiving
    assert sessions.list_resumable_sessions() == []
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.PAUSED_LIMIT
    assert sessions.list_resumable_sessions() == []


def _archived_steps(direct: DirectRun) -> list[bool]:
    steps = direct.runs.step_sessions(direct.run.id)
    return [step.archiving or step.archived_at is not None for step in steps]


def test_the_steps_of_a_run_are_archived_only_when_the_run_is_done(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    execution = LoggingNode()
    direct = start_direct_run(lifecycle[0], stored_session, execution, GATED)
    direct.finish_with_failed_checks(execution, stored_session[0])
    direct.runner.tick()
    assert _archived_steps(direct) == [False] * 2
    execution.checked = False
    last = direct.runs.step_sessions(direct.run.id)[-1].id
    direct.service.consume_logs(last)
    direct.runner.tick()
    assert direct.runs.get_run(direct.run.id).state is OrchestratorRunState.WAITING_INPUT
    assert _archived_steps(direct) == [False] * 2

    direct.runner.approve(direct.run.id, last)

    assert direct.runs.get_run(direct.run.id).state is OrchestratorRunState.COMPLETED
    assert _archived_steps(direct) == [True] * 2
    run_jobs(direct.service)
    ended = direct.runs.step_sessions(direct.run.id)
    assert [step.state for step in ended] == [SessionState.COMPLETED] * 2
    assert all(step.archived_at for step in ended)


@pytest.mark.parametrize("state", [OrchestratorRunState.CANCELLED, OrchestratorRunState.FAILED])
def test_a_cancelled_run_archives_its_steps_and_a_failed_one_does_not(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], state: OrchestratorRunState
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    (step,) = direct.runs.step_sessions(direct.run.id)
    if state is OrchestratorRunState.CANCELLED:
        cancel_now(direct.service, step.id)
    else:
        execution.removed.append("1")
        direct.service.fail_missing_container(step)

    for _ in range(3):
        run_jobs(direct.service)
        direct.runner.tick()

    assert direct.runs.get_run(direct.run.id).state is state
    assert _archived_steps(direct) == [state is OrchestratorRunState.CANCELLED]


def test_a_run_does_not_end_while_the_archive_of_a_step_cannot_be_saved(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    execution = LoggingNode()
    execution.checked = False
    direct = start_direct_run(lifecycle[0], stored_session, execution)
    (step,) = direct.runs.step_sessions(direct.run.id)
    cancel_now(direct.service, step.id)

    def refuse(*_: object) -> None:
        raise OSError("disk full")

    with monkeypatch.context() as patch:
        patch.setattr(SqliteActionRepository, "save_closing", refuse)
        direct.runner.tick()
    assert direct.runs.get_run(direct.run.id).state is OrchestratorRunState.RUNNING
    assert _archived_steps(direct) == [False]

    direct.runner.tick()
    assert direct.runs.get_run(direct.run.id).state is OrchestratorRunState.CANCELLED
    assert _archived_steps(direct) == [True]


def test_only_the_run_archives_the_session_of_a_step(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    direct = start_direct_run(lifecycle[0], stored_session, LoggingNode())
    (step,) = direct.runs.step_sessions(direct.run.id)

    with pytest.raises(ValueError, match="archives its own sessions"):
        direct.service.archive(step.id)

    assert _archived_steps(direct) == [False]


def test_the_upgrade_archives_ended_sessions_but_none_of_a_run_that_is_not_over(
    stored_session: tuple[Database, Session],
) -> None:
    database, working = stored_session
    sessions, runs = SqliteSessionRepository(database), SqliteOrchestratorRepository(database)
    ended_at = NOW - timedelta(days=40)

    def add_ended(run: OrchestratorRunState | None) -> UUID:
        identifier, link = uuid4(), None
        if run is not None:
            link = OrchestratorLink(run_id=uuid4(), step_id="implement")
            runs.create_run(
                OrchestratorRun(
                    id=link.run_id,
                    project_id=working.project_id,
                    node_id=working.node_id,
                    snapshot_id=working.snapshot_id,
                    name="build",
                    current_step_id=None,
                    state=run,
                    created_at=NOW,
                    updated_at=NOW,
                )
            )
        owner = link.run_id if link else identifier
        fields = {"orchestrator": link, "branch_name": f"nightdokk/{owner}"}
        state = {"state": SessionState.COMPLETED, "finished_at": ended_at}
        sessions.create_session(session_like(working, id=identifier, **fields, **state))
        return identifier

    ended = {run: add_ended(run) for run in (None, *OrchestratorRunState)}
    without_an_end_time = add_ended(None)
    with database.write() as conn:
        conn.execute(
            "UPDATE sessions SET finished_at = NULL WHERE id = ?", (str(without_an_end_time),)
        )
        conn.execute("ALTER TABLE sessions DROP COLUMN archived_at")
        conn.execute("DELETE FROM schema_migrations WHERE name LIKE '%archived_sessions%'")

    database.migrate()

    assert sessions.get_session(working.id).archived_at is None
    assert sessions.get_session(without_an_end_time).archived_at is None
    archived = {run for run, one in ended.items() if sessions.get_session(one).archived_at}
    assert archived == {None, OrchestratorRunState.COMPLETED, OrchestratorRunState.CANCELLED}
    assert sessions.get_session(ended[None]).archived_at == ended_at


def test_the_update_takes_the_name_of_the_step_out_of_the_titles_of_sessions(
    stored_session: tuple[Database, Session],
) -> None:
    database, alone = stored_session
    sessions, runs = SqliteSessionRepository(database), SqliteOrchestratorRepository(database)
    run = OrchestratorRun(
        id=uuid4(),
        project_id=alone.project_id,
        node_id=alone.node_id,
        snapshot_id=alone.snapshot_id,
        name="Fix it: now",
        current_step_id="implement",
        state=OrchestratorRunState.WAITING_INPUT,
        created_at=NOW,
        updated_at=NOW,
    )
    runs.create_run(run)
    link = OrchestratorLink(run_id=run.id, step_id="implement")
    worked = session_like(
        alone,
        id=uuid4(),
        orchestrator=link,
        title="Fix it: now: implement",
        branch_name=f"nightdokk/{run.id}",
    )
    sessions.create_session(worked)
    with database.write() as conn:
        conn.execute("DELETE FROM schema_migrations WHERE name LIKE '%titles_without_steps%'")

    database.migrate()

    assert sessions.get_session(worked.id).title == "Fix it: now"
    assert sessions.get_session(alone.id).title == alone.title
