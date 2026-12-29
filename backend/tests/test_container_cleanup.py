import sqlite3
from contextlib import suppress
from datetime import timedelta
from threading import Barrier, Event, Thread
from uuid import UUID

import pytest

from nightdokk.adapters.sqlite.database import Database, migration_directories
from nightdokk.adapters.sqlite.sessions import SqliteEventRepository, SqliteSessionRepository
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.endings import Endings
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.models import BlockedHost, NetworkBlockedPayload, Session
from nightdokk.core.ports import ContainerInfo, ContainerSpec, NodeUnavailableError
from nightdokk.core.state_machine import SessionState
from support import CancelDuringLaunch, Lifecycle, open_question, session_repositories

BLOCKED = NetworkBlockedPayload(hosts=(BlockedHost(host="example.com", count=1),), more_hosts=0)


def _reports(service: SessionService, session: Session) -> int:
    kinds = [event.kind for event in service.events_after(session.id, 0)]
    return kinds.count("network_blocked")


def _refuse(_: str) -> None:
    raise RuntimeError("podman stop failed")


def _ask(lifecycle: Lifecycle) -> int:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    service.consume_logs(session.id)
    return open_question(service, session.id)


def _lose_the_second_container(lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch) -> None:
    service, session, execution, _, _ = lifecycle
    question = _ask(lifecycle)
    update = SqliteSessionRepository.update_session

    def refuse_running(repository: SqliteSessionRepository, changed: Session) -> None:
        if changed.state is SessionState.RUNNING:
            raise sqlite3.OperationalError("database is locked")
        update(repository, changed)

    with monkeypatch.context() as patch:
        patch.setattr(SqliteSessionRepository, "update_session", refuse_running)
        patch.setattr(execution, "stop_container", _refuse)
        with suppress(RuntimeError):
            service.reply(session.id, question, "go on")
    assert [container.running for container in execution.list_managed_containers()] == [False, True]


def _end_without_stopping(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.running = True
    execution.lines = ["id\n", "done\n"]
    service.consume_logs(session.id)


def test_a_container_that_outlives_every_retry_is_stopped_once_podman_can(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    _end_without_stopping(lifecycle)
    repositories = session_repositories(stored_session[0])
    branches = BranchFetcher(repositories=repositories, host=service.host, environment={})
    cleanup = ContainerCleanup(service)

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", _refuse)
        for _ in range(2):
            branches.tick()
            cleanup.stop_unneeded()
        fetch = service.get_session(session.id).branch_fetch
        assert fetch is not None and fetch.kind == "failed"
    assert execution.stopped == []

    clock.offset += timedelta(seconds=9)
    cleanup.stop_unneeded()
    assert execution.stopped == []

    clock.offset += timedelta(seconds=1)
    cleanup.stop_unneeded()
    assert execution.stopped == ["1"]


def test_the_wait_between_tries_grows_and_starts_again_after_a_success(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, execution, clock, _ = lifecycle
    _end_without_stopping(lifecycle)
    cleanup = ContainerCleanup(lifecycle[0])
    tries: list[float] = []
    began = clock.now()

    def refuse(_: str) -> None:
        tries.append((clock.now() - began).total_seconds())
        raise RuntimeError("podman stop failed")

    monkeypatch.setattr(execution, "stop_container", refuse)
    for _ in range(75):
        cleanup.stop_unneeded()
        clock.offset += timedelta(seconds=10)

    assert tries == [0, 10, 40, 100, 400, 700]


@pytest.mark.parametrize("how", ["fetch", "cleanup"])
def test_the_proxy_of_a_lost_container_is_closed_and_reported_once(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
    how: str,
) -> None:
    service, session, execution, _, _ = lifecycle
    _lose_the_second_container(lifecycle, monkeypatch)
    execution.blocked = BLOCKED
    cleanup = ContainerCleanup(service)
    if how == "fetch":
        repositories = session_repositories(stored_session[0])
        branches = BranchFetcher(repositories=repositories, host=service.host, environment={})
        waiting = service.get_session(session.id)
        failed = waiting.validated_copy(state=SessionState.FAILED, question_id=None)
        repositories.sessions.update_session(failed)
        branches.tick()
    else:
        cleanup.stop_unneeded()

    assert execution.stopped == ["1", "2"]
    assert execution.released == ["1", "2"]
    cleanup.stop_unneeded()
    cleanup.remove_finished()
    assert execution.removed == ["1", "2"]
    assert _reports(service, session) == 2


def test_a_reply_and_a_cancel_that_stop_the_same_container_report_it_once(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.blocked = BLOCKED
    both_read = Barrier(2)
    release = execution.release_network

    def read_together(container_id: str) -> NetworkBlockedPayload | None:
        blocked = release(container_id)
        both_read.wait(5)
        return blocked

    monkeypatch.setattr(execution, "release_network", read_together)
    closing = [
        Thread(target=service.containers.close_network, args=(session.id, "1")) for _ in range(2)
    ]
    for thread in closing:
        thread.start()
    for thread in closing:
        thread.join(5)

    assert execution.released == ["1", "1"]
    assert _reports(service, session) == 1


def test_a_report_that_could_not_be_saved_is_saved_before_the_container_is_removed(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.blocked = BLOCKED

    def fail(*_: object) -> None:
        raise OSError("disk full")

    with monkeypatch.context() as patch:
        patch.setattr(SqliteEventRepository, "claim_network_report", fail)
        service.cancel(session.id)
    assert _reports(service, session) == 0

    ContainerCleanup(service).remove_finished()

    assert execution.removed == ["1"]
    assert _reports(service, session) == 1


def test_only_a_check_container_left_from_before_a_restart_is_stopped(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    folder = service.artifact_directory(session.id)
    egress = EgressPolicy(frozenset())
    check = UUID(int=1)
    execution.start_container(
        ContainerSpec(check, session.node_id, "image", folder, folder, ("sh",), "x", egress=egress)
    )

    ContainerCleanup(service).stop_unneeded()
    assert execution.stopped == []

    reconciler = StartupReconciler(service, execution)
    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", _refuse)
        reconciler.reconcile()
    clock.offset += timedelta(seconds=10)
    reconciler.cleanup.stop_unneeded()
    assert execution.stopped == ["2"]


def test_a_container_that_is_being_started_is_left_alone(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    question = _ask(lifecycle)
    cleanup = ContainerCleanup(service)
    start = execution.start_container

    def start_and_check(spec: ContainerSpec) -> str:
        container_id = start(spec)
        cleanup.stop_unneeded()
        return container_id

    monkeypatch.setattr(execution, "start_container", start_and_check)

    assert service.reply(session.id, question, "go on").container_id == "2"
    assert "2" not in execution.stopped
    cleanup.stop_unneeded()
    assert "2" not in execution.stopped


def test_a_reply_waits_for_the_cleanup_of_its_session(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    _lose_the_second_container(lifecycle, monkeypatch)
    question = open_question(service, session.id)
    waiting = Event()
    wait, stop = Endings.wait_until_free, execution.stop_container
    reply = Thread(target=service.reply, args=(session.id, question, "go on"))
    launched_meanwhile: list[int] = []

    def signal_and_wait(endings: Endings, session_id: UUID) -> None:
        waiting.set()
        wait(endings, session_id)

    def reply_meanwhile(container_id: str) -> None:
        reply.start()
        assert waiting.wait(5)
        launched_meanwhile.append(len(execution.launched))
        stop(container_id)

    monkeypatch.setattr(Endings, "wait_until_free", signal_and_wait)
    monkeypatch.setattr(execution, "stop_container", reply_meanwhile)
    ContainerCleanup(service).stop_unneeded()
    reply.join(5)

    assert launched_meanwhile == [2]
    assert service.get_session(session.id).container_id == "3"
    assert execution.stopped == ["1", "2"]


def test_one_container_that_does_not_stop_does_not_hold_back_the_next(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, _, execution, _, _ = lifecycle
    _lose_the_second_container(lifecycle, monkeypatch)
    execution.exited.clear()
    execution.stopped.clear()
    stop = execution.stop_container

    def refuse_the_first(container_id: str) -> None:
        if container_id == "1":
            _refuse(container_id)
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", refuse_the_first)
    ContainerCleanup(service).stop_unneeded()

    assert execution.stopped == ["2"]


def test_no_cleanup_begins_once_nightdokk_is_stopping(lifecycle: Lifecycle) -> None:
    service, _, execution, _, _ = lifecycle
    _end_without_stopping(lifecycle)
    service.starts.stop(1)

    with pytest.raises(StoppingError):
        ContainerCleanup(service).stop_unneeded()

    assert execution.stopped == []


@pytest.mark.parametrize("cancel_fails", [False, True])
def test_a_failed_start_waits_for_the_cancel_and_never_stays_in_provisioning(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, *, cancel_fails: bool
) -> None:
    service, session, execution, _, _ = lifecycle
    settling, listed = Event(), execution.list_managed_containers
    settle = Endings.wait_until_settled

    def fail(_: ContainerSpec) -> str:
        raise RuntimeError("no such image")

    def signal_and_settle(endings: Endings, session_id: UUID) -> None:
        settling.set()
        settle(endings, session_id)

    def answer_late() -> object:
        assert settling.wait(5)
        if cancel_fails:
            raise NodeUnavailableError
        return listed()

    monkeypatch.setattr(execution, "start_container", fail)
    monkeypatch.setattr(execution, "list_managed_containers", answer_late)
    monkeypatch.setattr(Endings, "wait_until_settled", signal_and_settle)
    cancel = CancelDuringLaunch(service, execution, monkeypatch)

    with suppress(RuntimeError):
        service.start(session, "hello")
    cancel.thread.join(5)

    ended = SessionState.FAILED if cancel_fails else SessionState.CANCELLED
    assert service.get_session(session.id).state is ended
    assert len(cancel.refused) == int(cancel_fails)


def test_a_cancel_sent_just_before_a_failed_start_is_recorded_still_wins(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    settle, listed = Endings.wait_until_settled, execution.list_managed_containers
    sent, settled_again = Event(), Event()
    cancel = Thread(target=service.cancel, args=(session.id,))

    def fail(_: ContainerSpec) -> str:
        raise RuntimeError("no such image")

    def answer_late() -> list[ContainerInfo]:
        sent.set()
        assert settled_again.wait(5)
        return listed()

    def cancel_after_settling(endings: Endings, session_id: UUID) -> None:
        if sent.is_set():
            settled_again.set()
            settle(endings, session_id)
            return
        settle(endings, session_id)
        cancel.start()
        assert sent.wait(5)

    monkeypatch.setattr(execution, "start_container", fail)
    monkeypatch.setattr(execution, "list_managed_containers", answer_late)
    monkeypatch.setattr(Endings, "wait_until_settled", cancel_after_settling)

    assert service.start(session, "hello").state is SessionState.CANCELLED
    cancel.join(5)
    assert not cancel.is_alive()


@pytest.mark.parametrize(("state", "reported"), [("running", False), ("completed", True)])
def test_the_update_counts_only_ended_containers_as_reported(
    stored_session: tuple[Database, Session], state: str, *, reported: bool
) -> None:
    database, session = stored_session
    with database.connect() as conn, conn:
        conn.execute("DROP TABLE network_reports")
        conn.execute("DELETE FROM schema_migrations WHERE name LIKE '%network_reports%'")
        conn.execute(
            "UPDATE sessions SET container_id = 'old', state = ? WHERE id = ?",
            (state, str(session.id)),
        )
    database.migrate(migration_directories())

    assert SqliteEventRepository(database).claim_network_report(session.id, "old") is not reported


@pytest.mark.parametrize("line", ["wait\n", "quota\n", "done\n"])
def test_podman_is_never_asked_while_the_database_is_locked(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    monkeypatch: pytest.MonkeyPatch,
    line: str,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", line]
    stop, release = execution.stop_container, execution.release_network
    written: list[bool] = []

    def write() -> None:
        with SqliteSessionRepository(stored_session[0]).stream_transaction():
            written.append(True)

    def write_from_another_thread() -> None:
        writer = Thread(target=write)
        writer.start()
        writer.join(1)
        assert not writer.is_alive()

    def stop_and_write(container_id: str) -> None:
        write_from_another_thread()
        stop(container_id)

    def release_and_write(container_id: str) -> NetworkBlockedPayload | None:
        write_from_another_thread()
        return release(container_id)

    monkeypatch.setattr(execution, "stop_container", stop_and_write)
    monkeypatch.setattr(execution, "release_network", release_and_write)
    service.consume_logs(session.id)

    assert len(written) == (1 if line == "done\n" else 2)


def test_a_container_started_while_the_removal_looks_around_keeps_its_log(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    question = _ask(lifecycle)
    listed = execution.list_managed_containers

    def reply_first() -> list[ContainerInfo]:
        monkeypatch.setattr(execution, "list_managed_containers", listed)
        service.reply(session.id, question, "go on")
        execution.exited.add("2")
        return listed()

    monkeypatch.setattr(execution, "list_managed_containers", reply_first)
    ContainerCleanup(service).remove_finished()

    assert service.get_session(session.id).container_id == "2"
    assert "2" not in execution.removed
    execution.lines = ["done\n"]
    assert service.consume_logs(session.id).state is SessionState.COMPLETED


def _reject_reports(database: Database, *, reject: bool) -> None:
    statement = (
        "CREATE TRIGGER reject BEFORE INSERT ON network_reports "
        "BEGIN SELECT RAISE(ABORT, 'no reports'); END"
        if reject
        else "DROP TRIGGER reject"
    )
    with database.connect() as conn, conn:
        conn.execute(statement)


def test_a_report_the_database_refuses_neither_stops_a_cancel_nor_gets_lost(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.blocked = BLOCKED
    cleanup = ContainerCleanup(service)

    _reject_reports(stored_session[0], reject=True)
    assert service.cancel(session.id).state is SessionState.CANCELLED
    cleanup.remove_finished()
    assert execution.removed == []

    _reject_reports(stored_session[0], reject=False)
    cleanup.remove_finished()
    assert execution.removed == ["1"]
    assert _reports(service, session) == 1


def test_a_report_that_can_never_be_read_does_not_keep_the_container_for_ever(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    service.cancel(session.id)
    cleanup = ContainerCleanup(service)
    monkeypatch.setattr(execution, "release_network", _refuse)

    cleanup.remove_finished()
    cleanup.remove_finished()
    assert execution.removed == []

    cleanup.remove_finished()
    assert execution.removed == ["1"]


def test_one_container_that_cannot_be_removed_does_not_hold_back_the_next(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, _, execution, _, _ = lifecycle
    _lose_the_second_container(lifecycle, monkeypatch)
    cleanup = ContainerCleanup(service)
    cleanup.stop_unneeded()
    removed: list[str] = []

    def remove(container_id: str) -> None:
        if container_id == "1":
            _refuse(container_id)
        removed.append(container_id)

    monkeypatch.setattr(execution, "remove_container", remove)
    cleanup.remove_finished()

    assert removed == ["2"]


def test_nothing_else_changes_the_containers_of_a_session_during_a_removal(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    _ask(lifecycle)
    remove = execution.remove_container
    changed: list[Session] = []

    def change_meanwhile(container_id: str) -> None:
        service.change_containers(session.id, changed.append)
        remove(container_id)

    monkeypatch.setattr(execution, "remove_container", change_meanwhile)
    ContainerCleanup(service).remove_finished()

    assert execution.removed == ["1"]
    assert changed == []
    service.change_containers(session.id, changed.append)
    assert len(changed) == 1


def _check_container(lifecycle: Lifecycle) -> str:
    service, session, execution, _, _ = lifecycle
    folder = service.artifact_directory(session.id)
    policy = EgressPolicy(frozenset())
    return execution.start_container(
        ContainerSpec(UUID(int=1), session.node_id, "image", folder, folder, ("sh",), "x", policy)
    )


def test_a_check_that_never_starts_is_discarded_after_the_next_removal(
    lifecycle: Lifecycle,
) -> None:
    service, _, execution, _, _ = lifecycle
    check = _check_container(lifecycle)
    execution.unstarted.add(check)
    cleanup = ContainerCleanup(service)
    cleanup.remove_finished()
    cleanup.stop_unneeded()
    assert execution.discarded == []

    cleanup.remove_finished()
    cleanup.stop_unneeded()
    assert execution.discarded == [check]


def test_a_check_that_is_being_started_is_never_taken_for_a_leftover(lifecycle: Lifecycle) -> None:
    service, _, execution, _, _ = lifecycle
    check = _check_container(lifecycle)
    cleanup = ContainerCleanup(service)
    execution.unstarted.add(check)
    cleanup.remove_finished()
    cleanup.stop_unneeded()
    execution.unstarted.clear()
    cleanup.stop_unneeded()
    assert (execution.discarded, execution.stopped, execution.removed) == ([], [], [])
