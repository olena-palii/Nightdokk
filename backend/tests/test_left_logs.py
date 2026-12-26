import gzip
import os
from pathlib import Path
from threading import Thread
from uuid import UUID, uuid4

import pytest

from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import Session
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, log_readers

LOG = b"first line\nsecond line\n"


def a_session(lifecycle: Lifecycle) -> Session:
    service, previous, _, _, _ = lifecycle
    identifier = uuid4()
    fresh = previous.validated_copy(id=identifier, branch_name=f"nightdokk/{identifier}")
    return service.start(fresh, "hello")


def leave_log(service: SessionService, session_id: UUID) -> Path:
    stream = service.artifact_directory(session_id) / "stream.jsonl"
    stream.with_name("stream.jsonl.gz").unlink(missing_ok=True)
    stream.write_bytes(LOG)
    return stream


def ended_with_log(lifecycle: Lifecycle) -> Path:
    service = lifecycle[0]
    session = a_session(lifecycle)
    service.cancel(session.id)
    return leave_log(service, session.id)


def restart(lifecycle: Lifecycle) -> None:
    service, _, execution, _, _ = lifecycle
    StartupReconciler(service, execution).reconcile()


def assert_compressed(stream: Path) -> None:
    assert gzip.decompress(stream.with_name("stream.jsonl.gz").read_bytes()) == LOG
    assert not stream.exists()


def test_a_start_compresses_the_logs_of_ended_sessions(lifecycle: Lifecycle) -> None:
    service, _, execution, _, _ = lifecycle
    cancelled = ended_with_log(lifecycle)
    finished = a_session(lifecycle)
    execution.lines = ["id\n", "done\n"]
    service.consume_logs(finished.id)
    failed = a_session(lifecycle)
    service.fail_reading(failed.id, "broken")
    streams = [cancelled, *(leave_log(service, ended.id) for ended in (finished, failed))]

    restart(lifecycle)

    states = [service.get_session(ended.id).state for ended in (finished, failed)]
    assert states == [SessionState.COMPLETED, SessionState.FAILED]
    for stream in streams:
        assert_compressed(stream)


@pytest.mark.parametrize("line", ["wait\n", "quota\n"])
def test_a_start_leaves_the_log_of_a_session_that_has_not_ended(
    lifecycle: Lifecycle, line: str
) -> None:
    service, _, execution, _, _ = lifecycle
    session = a_session(lifecycle)
    execution.lines = ["id\n", line]
    service.consume_logs(session.id)
    stream = leave_log(service, session.id)

    restart(lifecycle)

    assert stream.read_bytes() == LOG
    assert not stream.with_name("stream.jsonl.gz").exists()


@pytest.mark.parametrize(
    "death",
    [
        (Path, "unlink", "stream.pending"),
        (Path, "unlink", "stream.jsonl.gz.tmp"),
        (gzip.GzipFile, "write", None),
        (Path, "replace", "stream.jsonl.gz.tmp"),
        (Path, "unlink", "stream.jsonl"),
    ],
)
def test_a_later_start_finishes_a_compression_that_died(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch, death: tuple[object, str, str | None]
) -> None:
    owner, step, name = death
    stream = ended_with_log(lifecycle)
    real = getattr(owner, step)
    died: list[str] = []

    def die(*args: object, **kwargs: object) -> None:
        if name is None or (isinstance(args[0], Path) and args[0].name == name):
            died.append(step)
            raise KeyboardInterrupt
        real(*args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(owner, step, die)
        for _ in range(2):
            with pytest.raises(KeyboardInterrupt):
                restart(lifecycle)

    restart(lifecycle)

    assert died == [step, step]
    assert_compressed(stream)


def test_a_log_that_cannot_be_compressed_does_not_stop_the_others(
    lifecycle: Lifecycle, caplog: pytest.LogCaptureFixture
) -> None:
    streams = [ended_with_log(lifecycle) for _ in range(3)]
    broken = sorted(streams)[:2]
    for stream in broken:
        stream.with_name("stream.jsonl.gz").mkdir()

    restart(lifecycle)

    for stream in broken:
        assert stream.read_bytes() == LOG
        assert f"The log {stream} could not be compressed" in caplog.text
    for stream in set(streams) - set(broken):
        assert_compressed(stream)


def test_a_pipe_in_place_of_a_log_does_not_block_the_start(
    lifecycle: Lifecycle, caplog: pytest.LogCaptureFixture
) -> None:
    stream = ended_with_log(lifecycle)
    stream.unlink()
    os.mkfifo(stream)
    start = Thread(target=restart, args=(lifecycle,), daemon=True)

    start.start()
    start.join(10)

    assert not start.is_alive()
    assert f"The log {stream} could not be compressed" in caplog.text


@pytest.mark.parametrize("name", ["not-a-session", str(UUID(int=1))])
def test_a_log_of_no_known_session_stays(
    lifecycle: Lifecycle, caplog: pytest.LogCaptureFixture, name: str
) -> None:
    artifacts = lifecycle[0].host.storage.artifacts
    (artifacts / name).mkdir()
    (artifacts / name / "stream.jsonl").write_bytes(LOG)
    (artifacts / "no-log").mkdir()
    ended = ended_with_log(lifecycle)

    restart(lifecycle)

    assert (artifacts / name / "stream.jsonl").read_bytes() == LOG
    assert name in caplog.text
    assert "no-log" not in caplog.text
    assert_compressed(ended)


def test_logs_left_before_a_start_are_compressed_before_any_log_is_read(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, _, execution, _, _ = lifecycle
    ended = ended_with_log(lifecycle)
    a_session(lifecycle)
    execution.running = True
    log_readers(service).clear()
    compressed: list[bool] = []

    def note_start(session_id: UUID, container_id: str) -> None:
        compressed.append(not ended.exists())

    monkeypatch.setattr(service.readers, "start", note_start)

    restart(lifecycle)

    assert compressed == [True]
