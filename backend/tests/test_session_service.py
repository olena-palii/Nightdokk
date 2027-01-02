import gzip
import json
from datetime import timedelta

import pytest

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteEventRepository
from nightdokk.app.recovery import UNFINISHED
from nightdokk.app.stream_files import ReplyFile
from nightdokk.core.models import Session
from nightdokk.core.ports import (
    TokenCounts,
)
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, archive_now, open_question


def test_only_an_archive_compresses_logs_and_records_unknown_usage(lifecycle: Lifecycle) -> None:
    service, session, execution, _, usage = lifecycle
    execution.lines = ["id\n", "raw agent output\n", "done\n"]
    assert service.start(session, "hello").state is SessionState.RUNNING
    assert service.consume_logs(session.id).state is SessionState.COMPLETED
    directory = service.artifact_directory(session.id)
    assert (directory / "stream.jsonl").read_bytes() == b"id\nraw agent output\ndone\n"
    archive_now(service, session.id)
    assert not (directory / "stream.jsonl").exists()
    assert (
        gzip.decompress((directory / "stream.jsonl.gz").read_bytes())
        == b"id\nraw agent output\ndone\n"
    )
    assert all(
        "raw agent output" not in event.payload_json
        for event in service.events_after(session.id, 0)
    )
    assert usage.usage_by_model(session.id) == {None: TokenCounts(2, 1)}


def test_reply_with_attachment_resumes_provider(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    session = session.validated_copy(needs_graphics=True)
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    assert service.consume_logs(session.id).state is SessionState.WAITING_INPUT
    resumed = service.reply(
        session.id,
        open_question(service, session.id),
        "Use this",
        (ReplyFile("input.txt", "text/plain", b"yes"),),
    )
    assert resumed.state is SessionState.RUNNING
    assert resumed.needs_graphics is True
    assert [spec.needs_graphics for spec in execution.launched] == [True, True]
    assert execution.launched[-1].command[:3] == ("provider", "--resume", "provider-id")
    (artifact,) = service.list_artifacts(session.id)
    assert (service.artifact_directory(session.id) / artifact.relative_path).read_bytes() == b"yes"
    assert artifact.relative_path in execution.launched[-1].command[-1]


def test_resume_requires_expired_limit(lifecycle: Lifecycle) -> None:
    service, session, execution, clock, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "quota\n"]
    assert service.consume_logs(session.id).state is SessionState.PAUSED_LIMIT
    with pytest.raises(ValueError, match="expired"):
        service.resume_limit(session.id)
    clock.offset = timedelta(minutes=6)
    assert service.resume_limit(session.id).state is SessionState.RUNNING


def test_an_unknown_line_is_visible_in_the_session_once(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "prompt")
    execution.lines = ["new a", "new a", "done"]
    assert service.consume_logs(session.id).state is SessionState.COMPLETED
    events = service.events_after(session.id, 0)
    assert [json.loads(e.payload_json) for e in events if e.kind == "warning"] == [
        {"shape": "a", "provider": "codex", "stream_offset": 0}
    ]


def test_warnings_past_the_limit_leave_one_truncation_marker(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, execution, clock, _ = lifecycle
    events = SqliteEventRepository(stored_session[0])
    service.start(session, "prompt")
    for number in range(20):
        payload = json.dumps({"shape": str(number)})
        events.append_event(session.id, "warning", payload, clock.now())
    execution.lines = ["new y", "new z"]
    service.consume_logs(session.id)
    warnings = events.list_events(session.id, kind="warning")
    assert len(warnings) == 21
    assert json.loads(warnings[-1].payload_json)["shape"] == "(truncated)"


def test_a_suppressed_warning_does_not_count_towards_the_event_limit(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    service, session, execution, clock, _ = lifecycle
    events = SqliteEventRepository(stored_session[0])
    service.start(session, "prompt")
    events.append_event(session.id, "warning", json.dumps({"shape": "a"}), clock.now())
    while events.count_events(session.id) < 30:
        events.append_event(session.id, "tool_call", "{}", clock.now())
    execution.lines = ["new a"]
    assert service.consume_logs(session.id).error_message == UNFINISHED


def test_preflight_failure_stores_no_session(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    execution.disk_full = True
    with pytest.raises(OSError, match="disk full"):
        service.start(session, "hello")
    with pytest.raises(LookupError):
        service.get_session(session.id)
    assert execution.launched == []


def test_circuit_breaker_stops_container(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["x" * 65]
    assert service.consume_logs(session.id).state is SessionState.FAILED
    assert execution.stopped == ["1"]


def test_a_reply_with_a_bad_file_name_writes_no_file_and_keeps_the_question(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    service.consume_logs(session.id)
    question = open_question(service, session.id)
    files = (ReplyFile("good.txt", "text/plain", b"a"), ReplyFile("../bad.txt", "text/plain", b"b"))
    with pytest.raises(ValueError, match="filename"):
        service.reply(session.id, question, "go on", files)
    assert service.list_artifacts(session.id) == []
    assert list(service.artifact_directory(session.id).glob("*.txt")) == []
    assert service.get_session(session.id).question_id == question
