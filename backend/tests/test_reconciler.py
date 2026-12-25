import gzip
from datetime import timedelta
from uuid import UUID, uuid4

import pytest

from nightdokk.app.limits import LimitScheduler
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.ports import ContainerSpec, TokenCounts
from nightdokk.core.state_machine import SessionState
from support import Lifecycle


@pytest.mark.parametrize("running", [True, False])
def test_container_replay_is_idempotent(lifecycle: Lifecycle, running: bool) -> None:
    service, session, execution, _, usage = lifecycle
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
    attached: list[UUID] = []
    StartupReconciler(service, execution, attached.append).reconcile()
    if running:
        assert attached == [session.id]
        service.consume_logs(session.id)
    else:
        assert attached == []

    final = service.get_session(session.id)
    assert final.state is SessionState.COMPLETED
    assert final.stream_line_offset == 3
    assert usage.usage_by_model(session.id) == {None: TokenCounts(7, 4)}
    assert [event.kind for event in service.events_after(session.id, 0)].count("tool_call") == 1
    assert gzip.decompress(path.with_suffix(".jsonl.gz").read_bytes()) == b"id\nprogress\ndone\n"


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
    attached: list[UUID] = []
    StartupReconciler(service, execution, attached.append).reconcile()
    assert execution.stopped == ["1"]
    assert attached == []


def test_scheduler_resumes_expired_pause_with_fresh_offset(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "quota\n"]
    paused = service.consume_logs(session.id)
    assert paused.state is SessionState.PAUSED_LIMIT
    assert paused.stream_line_offset == 2
    attached: list[UUID] = []
    scheduler = LimitScheduler(service, clock, attached.append)
    scheduler.tick()
    assert attached == []

    clock.offset = timedelta(minutes=6)
    scheduler.tick()
    resumed = service.get_session(session.id)
    assert resumed.state is SessionState.RUNNING
    assert resumed.container_id != paused.container_id
    assert resumed.stream_line_offset == 0
    assert attached == [session.id]


def test_a_log_that_cannot_be_archived_stops_only_one_start(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.launched.clear()
    artifacts = service.artifact_directory(session.id)
    artifacts.mkdir(parents=True, exist_ok=True)
    (artifacts / "stream.jsonl").write_text("line\n", encoding="utf-8")
    (artifacts / "stream.jsonl.gz.tmp").touch()
    reconciler = StartupReconciler(service, execution, lambda _: None)

    with pytest.raises(FileExistsError):
        reconciler.reconcile()

    reconciler.reconcile()
    assert service.get_session(session.id).state is SessionState.FAILED
