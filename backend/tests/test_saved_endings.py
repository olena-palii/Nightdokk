from collections.abc import Callable
from contextlib import suppress
from datetime import timedelta

import pytest

from nightdokk.adapters.sqlite.database import Database, migration_directories
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import Session, StopKind
from nightdokk.core.ports import NodeUnavailableError
from nightdokk.core.state_machine import SessionState
from support import BLOCKED, Lifecycle, after_a_restart, log_readers, open_question, run_jobs

type Report = Callable[[SessionService, Session], object]

ENDINGS = {
    "a question": (["id\n", "wait\n"], SessionState.WAITING_INPUT, "end"),
    "a limit": (["id\n", "quota\n"], SessionState.PAUSED_LIMIT, "pause"),
    "a finished answer": (["id\n", "done\n"], SessionState.COMPLETED, "end"),
    "too much output": (["id\n", "x" * 70], SessionState.FAILED, "failure"),
}


def _refuse(_: str) -> None:
    raise RuntimeError("podman stop failed")


def _actions(database: Database) -> list[tuple[str, str, str | None]]:
    with database.connect() as conn:
        rows = conn.execute("SELECT kind, state, container_id FROM session_actions ORDER BY id")
        return [(row[0], row[1], row[2]) for row in rows]


def _end_while_podman_refuses(
    lifecycle: Lifecycle, lines: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = lines
    execution.running = True
    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", _refuse)
        service.consume_logs(session.id)
    execution.running = None
    execution.exited.clear()
    log_readers(service).clear()


def _carry_out_waiting(service: SessionService) -> None:
    log_readers(service).clear()
    service.waiting_actions.carry_out_waiting()
    run_jobs(service)


@pytest.mark.parametrize("ending", ENDINGS.values(), ids=ENDINGS)
def test_an_end_is_kept_over_a_restart_and_shown_when_its_container_has_stopped(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
    ending: tuple[list[str], SessionState, str],
) -> None:
    service, session, execution, _, _ = lifecycle
    database, (lines, state, kind) = stored_session[0], ending
    _end_while_podman_refuses(lifecycle, lines, monkeypatch)

    waiting = service.get_session(session.id)
    assert (waiting.state, waiting.ending) == (SessionState.RUNNING, True)
    assert _actions(database) == [(kind, "waiting", "1")]

    service = after_a_restart(service, database)
    _carry_out_waiting(service)

    ended = service.get_session(session.id)
    assert (ended.state, ended.ending) == (state, False)
    assert _actions(database) == [(kind, "carried_out", "1")]
    assert execution.stopped == ["1"]
    assert len(execution.launched) == 1


def test_a_question_that_waited_for_its_container_can_be_answered(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    _end_while_podman_refuses(lifecycle, ["id\n", "wait\n"], monkeypatch)
    _carry_out_waiting(service)

    service.reply(session.id, open_question(service, session.id), "this file")

    assert len(execution.launched) == 2


def test_a_question_is_kept_when_its_event_expires_before_its_container_stops(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, clock, _ = lifecycle
    _end_while_podman_refuses(lifecycle, ["id\n", "wait\n"], monkeypatch)
    (asked,) = (e for e in service.events_after(session.id, 0) if e.kind == "input_requested")
    after = clock.now() + timedelta(days=1)
    SqliteRetentionRepository(stored_session[0]).prune_events_before(after)
    assert service.events_after(session.id, 0) == []

    _carry_out_waiting(service)

    waiting = service.get_session(session.id)
    assert (waiting.state, waiting.question_id) == (SessionState.WAITING_INPUT, asked.id)


def test_an_end_cut_off_after_its_container_stopped_still_reports_the_refused_hosts(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "done\n"]
    execution.running = True
    execution.blocked = BLOCKED
    release = execution.release_network

    def release_and_die(container_id: str) -> None:
        release(container_id)
        raise KeyboardInterrupt

    with monkeypatch.context() as patch, pytest.raises(KeyboardInterrupt):
        patch.setattr(execution, "release_network", release_and_die)
        service.consume_logs(session.id)
    execution.running = None

    service = after_a_restart(service, stored_session[0])
    _carry_out_waiting(service)

    assert service.get_session(session.id).state is SessionState.COMPLETED
    kinds = [event.kind for event in service.events_after(session.id, 0)]
    assert kinds.count("network_blocked") == 1


def test_a_cancel_replaces_an_end_that_waits(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, _, _, _ = lifecycle
    _end_while_podman_refuses(lifecycle, ["id\n", "wait\n"], monkeypatch)

    assert service.cancel(session.id).cancelling
    run_jobs(service)

    ended = service.get_session(session.id)
    assert (ended.state, ended.question_id) == (SessionState.CANCELLED, None)
    assert _actions(stored_session[0]) == [
        ("end", "replaced", "1"),
        ("cancel", "carried_out", None),
    ]


def test_a_stalled_stop_keeps_its_reason_over_a_restart(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", _refuse)
        service.stop(session.id, StopKind.STALLED)
    assert service.get_session(session.id).state is SessionState.RUNNING

    service = after_a_restart(service, stored_session[0])
    _carry_out_waiting(service)

    failed = service.get_session(session.id)
    assert failed.state is SessionState.FAILED
    assert failed.stop is not None and failed.stop.kind is StopKind.STALLED


def _fail_reading(service: SessionService, read: Session) -> None:
    service.fail_reading(read, "the log is broken")


def _record_an_outage(service: SessionService, read: Session) -> None:
    service.hold_for_problem(read, NodeUnavailableError())


def _find_silence(service: SessionService, read: Session) -> None:
    def list_old(**_: object) -> list[Session]:
        return [read]

    def is_silent(*_: object) -> bool:
        return True

    scheduler = LimitScheduler(service, service.host.clock)
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(service, "list_sessions", list_old)
        patch.setattr("nightdokk.app.limits.is_stalled", is_silent)
        scheduler.tick()


@pytest.mark.parametrize("report", [_fail_reading, _record_an_outage, _find_silence])
def test_a_late_report_about_an_old_container_changes_nothing(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], report: Report
) -> None:
    service, session, execution, _, _ = lifecycle
    old = service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    service.consume_logs(session.id)
    service.reply(session.id, open_question(service, session.id), "this file")
    before, saved = service.get_session(session.id), _actions(stored_session[0])
    assert (before.state, before.container_id) == (SessionState.RUNNING, "2")

    report(service, old)

    assert service.get_session(session.id) == before
    assert _actions(stored_session[0]) == saved
    assert execution.stopped == ["1"]

    report(service, before)

    assert _actions(stored_session[0])[:-1] == saved
    assert _actions(stored_session[0])[-1][2] == "2"


def test_after_a_restart_only_the_executor_touches_a_session_whose_end_waits(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    _end_while_podman_refuses(lifecycle, ["id\n", "wait\n"], monkeypatch)
    before = service.get_session(session.id)
    stopped: list[str] = []
    monkeypatch.setattr(execution, "stop_container", stopped.append)
    service = after_a_restart(service, stored_session[0])
    StartupReconciler(service, execution).reconcile()
    scheduler, cleanup = LimitScheduler(service, clock), ContainerCleanup(service)
    for _ in range(40):
        clock.offset += timedelta(minutes=1)
        with suppress(NodeUnavailableError):
            scheduler.tick()
        cleanup.stop_unneeded()
        cleanup.remove_finished()

    assert stopped == []
    assert log_readers(service) == []
    assert service.get_session(session.id) == before


def test_an_end_is_kept_when_its_container_is_gone_after_a_restart(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    _end_while_podman_refuses(lifecycle, ["id\n", "wait\n"], monkeypatch)
    execution.removed.append("1")

    service = after_a_restart(service, stored_session[0])
    StartupReconciler(service, execution).reconcile()
    _carry_out_waiting(service)

    assert service.get_session(session.id).state is SessionState.WAITING_INPUT


def test_the_update_keeps_a_cancel_that_waits(stored_session: tuple[Database, Session]) -> None:
    database, session = stored_session
    with database.connect() as conn, conn:
        conn.execute("DROP TABLE session_actions")
        conn.execute("DELETE FROM schema_migrations WHERE name LIKE '%session_actions%'")
        conn.execute("DELETE FROM schema_migrations WHERE name LIKE '%saved_endings%'")
        old = next(migration_directories()[0].glob("*_session_actions.sql"))
        conn.executescript(old.read_text(encoding="utf-8"))
        conn.execute("INSERT INTO schema_migrations VALUES (?, '2026-12-31')", (old.name,))
        conn.execute(
            "INSERT INTO session_actions (session_id, kind, state, created_at)"
            " VALUES (?, 'cancel', 'waiting', '2026-12-31')",
            (str(session.id),),
        )

    database.migrate(migration_directories())

    assert _actions(database) == [("cancel", "waiting", None)]
    assert SqliteSessionRepository(database).get_session(session.id).cancelling
