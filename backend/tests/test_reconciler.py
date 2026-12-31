import gzip
from collections.abc import Callable
from datetime import timedelta
from uuid import uuid4

import pytest

from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.models import Session
from nightdokk.core.ports import ContainerSpec, TokenCounts
from nightdokk.core.state_machine import SessionState
from support import (
    Lifecycle,
    after_a_restart,
    archive_now,
    cancel_now,
    log_readers,
    open_question,
    run_jobs,
)


@pytest.mark.parametrize("running", [True, False])
def test_container_replay_is_idempotent(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], running: bool
) -> None:
    service, session, execution, clock, usage = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "progress\n"]
    execution.interrupt = True
    with pytest.raises(ConnectionError, match="interrupted"):
        service.consume_logs(session.id)
    assert service.get_session(session.id).stream_line_offset == 2

    path = service.artifact_directory(session.id) / "stream.jsonl"
    prior_size = path.stat().st_size
    (execution.launched[0].workspace.parent / "stream.pending").write_text(
        f"1\n2\n{prior_size}\n", encoding="utf-8"
    )
    with path.open("ab") as stream:
        stream.write(b"done\n")

    execution.running = running
    execution.interrupt = False
    execution.lines.append("done\n")
    readers = log_readers(service)
    readers.clear()
    service = after_a_restart(service, stored_session[0])
    StartupReconciler(service, execution).reconcile()
    LimitScheduler(service, clock).tick()
    (read,) = readers
    read()

    final = service.get_session(session.id)
    assert final.state is SessionState.COMPLETED
    assert final.stream_line_offset == 3
    assert usage.usage_by_model(session.id) == {None: TokenCounts(7, 4)}
    assert [event.kind for event in service.events_after(session.id, 0)].count("tool_call") == 1
    archive_now(service, session.id)
    assert gzip.decompress(path.with_suffix(".jsonl.gz").read_bytes()) == b"id\nprogress\ndone\n"


@pytest.mark.parametrize("running", [True, False])
def test_the_recovery_leaves_a_session_to_its_cancel(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], *, running: bool
) -> None:
    service, session, execution, clock, _ = lifecycle
    start = execution.start_container

    def cut_off(spec: ContainerSpec) -> str:
        if running:
            start(spec)
        service.cancel(session.id)
        raise KeyboardInterrupt

    with pytest.MonkeyPatch.context() as patch, pytest.raises(KeyboardInterrupt):
        patch.setattr(execution, "start_container", cut_off)
        service.start(session, "hello")
    log_readers(service).clear()
    service = after_a_restart(service, stored_session[0])

    StartupReconciler(service, execution).reconcile()
    LimitScheduler(service, clock).tick()

    left = service.get_session(session.id)
    assert (left.state, left.cancelling) == (SessionState.PROVISIONING, True)
    service.waiting_actions.carry_out_waiting()
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.CANCELLED
    assert all(not one.running for one in execution.list_managed_containers())


def test_reconciler_stops_running_orphan(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    execution.running = True
    execution.start_container(
        ContainerSpec(
            uuid4(),
            session.node_id,
            "image",
            service.artifact_directory(session.id),
            service.artifact_directory(session.id),
            ("provider",),
            "codex",
            egress=EgressPolicy(frozenset()),
        )
    )
    readers = log_readers(service)
    readers.clear()
    StartupReconciler(service, execution).reconcile()
    assert (execution.discarded, execution.stopped) == (["1"], [])
    assert readers == []


def test_scheduler_resumes_expired_pause_with_fresh_offset(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "quota\n"]
    paused = service.consume_logs(session.id)
    assert paused.state is SessionState.PAUSED_LIMIT
    assert paused.stream_line_offset == 2
    readers = log_readers(service)
    readers.clear()
    scheduler = LimitScheduler(service, clock)
    scheduler.tick()
    assert readers == []

    clock.offset = timedelta(minutes=6)
    scheduler.tick()
    resumed = service.get_session(session.id)
    assert resumed.state is SessionState.RUNNING
    assert resumed.container_id != paused.container_id
    assert resumed.stream_line_offset == 0
    assert len(readers) == 1


def test_a_log_that_cannot_be_archived_does_not_stop_the_start(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.launched.clear()
    artifacts = service.artifact_directory(session.id)
    artifacts.mkdir(parents=True, exist_ok=True)
    (artifacts / "stream.jsonl").write_text("line\n", encoding="utf-8")
    (artifacts / "stream.jsonl.gz").mkdir()

    StartupReconciler(service, execution).reconcile()

    assert service.get_session(session.id).state is SessionState.FAILED


def test_a_first_start_cut_off_before_its_container_started_fails(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    _cut_off_the_start(lifecycle, monkeypatch, lambda: service.start(session, "hello"))
    service = after_a_restart(service, stored_session[0])

    StartupReconciler(service, execution).reconcile()

    failed = service.get_session(session.id)
    assert (failed.state, failed.error_message) == (
        SessionState.FAILED,
        "Managed container is missing",
    )
    assert execution.discarded == ["1"]


def test_a_cancel_removes_a_container_that_a_cut_off_resume_left(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    service.consume_logs(session.id)
    question = open_question(service, session.id)
    _cut_off_the_start(lifecycle, monkeypatch, lambda: service.reply(session.id, question, "go on"))
    service = after_a_restart(service, stored_session[0])

    assert cancel_now(service, session.id).state is SessionState.CANCELLED

    assert execution.discarded == ["2"]


def _cut_off_the_start(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, launch: Callable[[], object]
) -> None:
    execution = lifecycle[2]
    start = execution.start_container

    def create_only(spec: ContainerSpec) -> str:
        execution.unstarted.add(start(spec))
        raise KeyboardInterrupt

    with monkeypatch.context() as patch:
        patch.setattr(execution, "start_container", create_only)
        with pytest.raises(KeyboardInterrupt):
            launch()
