import gzip
from collections.abc import Iterator
from pathlib import Path
from threading import Event, Thread
from uuid import UUID

import pytest

from nightdokk.adapters.podman_commands import follow_within
from nightdokk.app.log_readers import READ_AGAIN_SECONDS, LogReaders
from nightdokk.app.stream_files import SavedLog
from nightdokk.core.models import Session, StopKind
from nightdokk.core.ports import NodeTimeoutError
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, log_readers, open_question, run_jobs


def test_a_log_that_was_cut_off_is_read_on_from_where_it_stopped(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "tool\n"]
    execution.interrupt = True
    waits: list[float] = []

    def reconnect(seconds: float) -> None:
        waits.append(seconds)
        execution.lines = ["id\n", "tool\n", "tool done\n", "done\n"]
        execution.interrupt = False

    LogReaders(service, service.host.spawn, reconnect).follow(session.id, "1")

    assert waits == [1]
    assert service.get_session(session.id).state is SessionState.COMPLETED
    kinds = [event.kind for event in service.events_after(session.id, 0)]
    assert kinds.count("tool_call") == 1


def test_an_error_of_podman_takes_the_place_of_no_line(
    lifecycle: Lifecycle, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    podman = tmp_path / "podman"
    begins = "#!/bin/sh\necho id\necho 'a warning' >&2\n"
    podman.write_text(f"{begins}printf wa\necho 'Error: one' >&2\necho two >&2\nexit 125\n")
    podman.chmod(0o755)
    waits: list[float] = []

    def answer_again(seconds: float) -> None:
        waits.append(seconds)
        podman.write_text(f"{begins}echo wait\n")

    def read_log(_: str) -> Iterator[str]:
        return follow_within((str(podman),), None)

    monkeypatch.setattr(execution, "stream_logs", read_log)

    LogReaders(service, service.host.spawn, answer_again).follow(session.id, "1")

    assert waits == [1]
    assert service.get_session(session.id).state is SessionState.WAITING_INPUT
    saved = service.artifact_directory(session.id) / "stream.jsonl"
    assert saved.read_text(encoding="utf-8") == "id\na warning\nwaError: one\ntwo\nwait\n"


@pytest.mark.parametrize("again", ["", "id\n", "id\na warning\n"])
def test_saved_output_is_kept_when_the_log_cannot_be_read_again(
    lifecycle: Lifecycle, again: str
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "a warning\n", "the last words\n"]
    execution.interrupt = True

    def cut_off_earlier(_: float) -> None:
        execution.lines = [*again.splitlines(keepends=True), "Error: gone\n"]

    LogReaders(service, service.host.spawn, cut_off_earlier).follow(session.id, "1")

    assert service.get_session(session.id).state is SessionState.FAILED
    archive = service.artifact_directory(session.id) / "stream.jsonl.gz"
    kept = gzip.decompress(archive.read_bytes()).decode()
    errors = "" if again == "" else "Error: gone\n"
    assert kept == f"id\na warning\nthe last words\n{errors}"


def test_output_that_is_saved_already_does_not_count_twice_against_the_limit(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    text = "x" * (service.host.storage.max_stream_bytes * 2 // 3) + "\n"
    execution.lines = ["id\n", text]
    execution.interrupt = True

    def answer_again(_: float) -> None:
        execution.lines = ["id\n", text, "done\n"]
        execution.interrupt = False

    LogReaders(service, service.host.spawn, answer_again).follow(session.id, "1")

    assert service.get_session(session.id).state is SessionState.COMPLETED


def test_a_line_whose_writing_was_cut_short_is_saved_and_counted_once(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    text = "x" * (service.host.storage.max_stream_bytes * 2 // 3) + "\n"
    execution.lines = ["id\n", text]
    append = SavedLog.append
    waits: list[float] = []

    def run_out_of_space(saved: SavedLog, added: bytes) -> None:
        append(saved, added[: len(added) // 2] if added == text.encode() else added)
        if added == text.encode():
            raise OSError("disk full")

    def make_room(seconds: float) -> None:
        waits.append(seconds)
        execution.lines = ["id\n", "Error: gone\n"]
        execution.interrupt = len(waits) == 1
        if len(waits) == 1:
            patch.undo()
        else:
            execution.lines = ["id\n", text, "wait\n"]

    with monkeypatch.context() as patch:
        patch.setattr(SavedLog, "append", run_out_of_space)
        LogReaders(service, service.host.spawn, make_room).follow(session.id, "1")

    assert waits == [1, 5]
    assert service.get_session(session.id).state is SessionState.WAITING_INPUT
    saved = service.artifact_directory(session.id) / "stream.jsonl"
    assert saved.read_text(encoding="utf-8") == f"id\nError: gone\n{text}wait\n"


def test_a_log_that_never_opens_fails_the_session_and_stops_its_container(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.interrupt = True
    waits: list[float] = []

    LogReaders(service, service.host.spawn, waits.append).follow(session.id, "1")

    failed = service.get_session(session.id)
    assert waits == list(READ_AGAIN_SECONDS)
    assert failed.state is SessionState.FAILED
    assert failed.error_message == ("The session log cannot be read: log connection interrupted")
    assert execution.stopped == ["1"]


def test_new_output_starts_the_count_of_failed_reads_again(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.interrupt = True
    waits: list[float] = []

    def add_a_line(seconds: float) -> None:
        waits.append(seconds)
        execution.lines.append("tool\n")
        execution.interrupt = len(waits) < 10

    LogReaders(service, service.host.spawn, add_a_line).follow(session.id, "1")

    assert waits == [1] * 10


def test_reading_ends_when_podman_goes_away(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n"]
    execution.interrupt = True
    waits: list[float] = []

    def shut_down(seconds: float) -> None:
        waits.append(seconds)
        execution.available = False

    LogReaders(service, service.host.spawn, shut_down).follow(session.id, "1")

    assert waits == [1]
    assert service.get_session(session.id).state is SessionState.PAUSED_LIMIT


def test_an_ended_log_is_opened_again_only_when_podman_is_back(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "done\n"]
    execution.available = False
    opened: list[bool] = []
    read = execution.read_ended_log

    def note_and_read(container_id: str, max_bytes: int) -> Iterator[str]:
        opened.append(execution.available)
        return read(container_id, max_bytes)

    monkeypatch.setattr(execution, "read_ended_log", note_and_read)
    log_readers(service).clear()
    service.readers = LogReaders(service, service.host.spawn)
    service.readers.note_ended("1")
    service.readers.start(session.id, "1")
    log_readers(service).pop()()
    assert opened == []

    execution.available = True
    service.readers.start_missing()
    log_readers(service).pop()()
    assert opened == [True]
    assert service.get_session(session.id).state is SessionState.COMPLETED


def test_a_session_that_cannot_be_ended_is_tried_again(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.interrupt = True
    waits: list[float] = []
    fail_reading = service.fail_reading
    attempts: list[UUID] = []

    def fail_second_time(session_id: UUID, error: str) -> None:
        attempts.append(session_id)
        if len(attempts) == 1:
            raise RuntimeError("podman stop failed")
        fail_reading(session_id, error)

    monkeypatch.setattr(service, "fail_reading", fail_second_time)

    LogReaders(service, service.host.spawn, waits.append).follow(session.id, "1")

    assert waits == [*READ_AGAIN_SECONDS, READ_AGAIN_SECONDS[-1]]
    assert service.get_session(session.id).state is SessionState.FAILED


def test_a_session_whose_stop_failed_is_read_on(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "done\n"]
    stopping, waiting, failed = Event(), Event(), Event()
    stop = execution.stop_container

    def refuse(_: str) -> None:
        stopping.set()
        assert waiting.wait(5)
        raise RuntimeError("podman stop failed")

    def wait(_: float) -> None:
        waiting.set()
        assert failed.wait(5)

    def stop_stalled() -> None:
        with pytest.raises(RuntimeError, match="podman stop failed"):
            service.stop(session.id, StopKind.STALLED)
        monkeypatch.setattr(execution, "stop_container", stop)
        failed.set()

    monkeypatch.setattr(execution, "stop_container", refuse)
    stopped = Thread(target=stop_stalled)
    stopped.start()
    assert stopping.wait(5)

    LogReaders(service, service.host.spawn, wait).follow(session.id, "1")
    stopped.join(5)

    assert service.get_session(session.id).state is SessionState.COMPLETED


def test_nobody_reads_the_log_of_a_session_that_is_being_cancelled(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "done\n"]
    service.cancel(session.id)

    def wait(_: float) -> None:
        pytest.fail("the reader goes on")

    LogReaders(service, service.host.spawn, wait).follow(session.id, "1")

    assert service.get_session(session.id).state is SessionState.RUNNING


def test_waiting_for_a_stop_costs_no_attempt_to_read(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    started = service.start(session, "hello")
    consume = service.consume_logs
    waits: list[float] = []
    reads: list[UUID] = []

    def cut_off_by_a_stop(session_id: UUID) -> Session:
        reads.append(session_id)
        return started if len(reads) <= 10 else consume(session_id)

    monkeypatch.setattr(service, "consume_logs", cut_off_by_a_stop)
    execution.lines = ["id\n", "done\n"]

    LogReaders(service, service.host.spawn, waits.append).follow(session.id, "1")

    assert waits == [1] * 10
    assert service.get_session(session.id).state is SessionState.COMPLETED


def test_a_question_is_kept_when_stopping_its_container_times_out_once(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    stop = execution.stop_container

    def hang_once(_: str) -> None:
        monkeypatch.setattr(execution, "stop_container", stop)
        raise NodeTimeoutError

    monkeypatch.setattr(execution, "stop_container", hang_once)

    LogReaders(service, service.host.spawn, lambda _: None).follow(session.id, "1")

    assert service.get_session(session.id).state is SessionState.WAITING_INPUT
    assert len(execution.launched) == 1


def test_a_reader_that_would_give_up_leaves_the_session_to_its_cancel(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.interrupt = True
    waits: list[float] = []
    fail_reading = service.fail_reading

    def cancel_first(session_id: UUID, error: str) -> None:
        service.cancel(session_id)
        fail_reading(session_id, error)

    monkeypatch.setattr(service, "fail_reading", cancel_first)

    LogReaders(service, service.host.spawn, waits.append).follow(session.id, "1")

    assert waits == [*READ_AGAIN_SECONDS, READ_AGAIN_SECONDS[-1]]
    assert service.get_session(session.id).state is SessionState.RUNNING
    run_jobs(service)
    assert service.get_session(session.id).state is SessionState.CANCELLED


def test_the_reader_of_an_old_container_leaves_the_next_one_alone(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    consume = service.consume_logs

    def fail_after_the_reply(session_id: UUID) -> Session:
        consume(session_id)
        service.reply(session_id, open_question(service, session_id), "go on")
        execution.available = False
        raise OSError("the log could not be closed")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(service, "consume_logs", fail_after_the_reply)
        LogReaders(service, service.host.spawn, lambda _: None).follow(session.id, "1")

    kept = service.get_session(session.id)
    assert (kept.state, kept.container_id) == (SessionState.RUNNING, "2")


def test_a_late_reader_of_an_old_container_does_not_read_the_next_one(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    execution.lines = ["id\n", "wait\n"]
    service.consume_logs(session.id)
    service.reply(session.id, open_question(service, session.id), "go on")
    execution.lines = ["id\n", "done\n"]

    LogReaders(service, service.host.spawn).follow(session.id, "1")

    assert service.get_session(session.id).state is SessionState.RUNNING
