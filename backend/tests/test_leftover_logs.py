import gzip
import os
from collections.abc import Callable
from pathlib import Path

import pytest

from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.core.models import Session
from nightdokk.core.ports import NodeUnavailableError
from nightdokk.core.state_machine import SessionState
from support import Lifecycle, after_a_restart, archive_now, come_back_to_life, log_readers, younger

type StoredSession = tuple[Database, Session]

LOG = b"id\ndone\n"


def _run(lifecycle: Lifecycle, session: Session, *, archive: bool) -> Path:
    service, _, execution, _, _ = lifecycle
    service.start(session, "hello")
    stream = service.artifact_directory(session.id) / "stream.jsonl"
    blocker = stream.with_name("stream.jsonl.gz.tmp")
    blocker.mkdir()
    execution.lines = ["id\n", "done\n"]
    service.consume_logs(session.id)
    if archive:
        archive_now(service, session.id)
    blocker.rmdir()
    log_readers(service).clear()
    return stream


def _archive_uncompressed(lifecycle: Lifecycle, session: Session) -> Path:
    stream = _run(lifecycle, session, archive=True)
    assert lifecycle[0].get_session(session.id).state is SessionState.COMPLETED
    assert stream.read_bytes() == LOG
    assert not _archive(stream).exists()
    return stream


def _archive(stream: Path) -> Path:
    return stream.with_name("stream.jsonl.gz")


def _start_again(lifecycle: Lifecycle, stored: StoredSession) -> list[Callable[[], None]]:
    service = after_a_restart(lifecycle[0], stored[0])
    StartupReconciler(service, lifecycle[2]).reconcile()
    jobs = log_readers(service)
    started = jobs.copy()
    jobs.clear()
    return started


def test_the_next_start_compresses_a_leftover_log_in_the_background(
    lifecycle: Lifecycle, stored_session: StoredSession
) -> None:
    stream = _archive_uncompressed(lifecycle, lifecycle[1])

    [compress] = _start_again(lifecycle, stored_session)

    assert stream.read_bytes() == LOG
    compress()
    assert gzip.decompress(_archive(stream).read_bytes()) == LOG
    assert not stream.exists()
    assert _start_again(lifecycle, stored_session) == []


@pytest.mark.parametrize(
    "death",
    [
        (Path, "unlink", "stream.pending"),
        (Path, "unlink", "stream.jsonl.gz.tmp"),
        (gzip.GzipFile, "write", None),
        (os, "link", "stream.jsonl.gz.tmp"),
    ],
)
def test_a_later_start_finishes_a_compression_that_died(
    lifecycle: Lifecycle,
    stored_session: StoredSession,
    monkeypatch: pytest.MonkeyPatch,
    death: tuple[object, str, str | None],
) -> None:
    owner, step, name = death
    service, session, _, _, _ = lifecycle
    stream = _archive_uncompressed(lifecycle, session)
    pending = service.logs.pending_path(session.id)
    pending.write_text("1\n2\n0\n", encoding="utf-8")
    real = getattr(owner, step)
    died: list[str] = []

    def die(*args: object, **kwargs: object) -> None:
        if name is None or (isinstance(args[0], Path) and args[0].name == name):
            died.append(step)
            raise KeyboardInterrupt
        real(*args, **kwargs)

    for _ in range(2):
        [compress] = _start_again(lifecycle, stored_session)
        with monkeypatch.context() as patch:
            patch.setattr(owner, step, die)
            with pytest.raises(KeyboardInterrupt):
                compress()
        assert stream.read_bytes() == LOG
    [compress] = _start_again(lifecycle, stored_session)
    compress()

    assert died == [step, step]
    assert gzip.decompress(_archive(stream).read_bytes()) == LOG
    assert not stream.exists()
    assert not pending.exists()


@pytest.mark.parametrize("name", ["stream.jsonl.gz", "STREAM.JSONL.GZ"])
def test_a_new_log_does_not_replace_the_archive(
    lifecycle: Lifecycle, stored_session: StoredSession, name: str
) -> None:
    stream = _archive_uncompressed(lifecycle, lifecycle[1])
    archive = stream.with_name(name)
    archive.write_bytes(gzip.compress(LOG))
    stream.write_bytes(b"from the agent\n")

    [compress] = _start_again(lifecycle, stored_session)
    compress()

    assert gzip.decompress(archive.read_bytes()) == LOG
    if archive.name == _archive(stream).name:
        assert stream.read_bytes() == b"from the agent\n"


def test_an_archive_made_before_the_container_stopped_is_not_replaced(
    lifecycle: Lifecycle, stored_session: StoredSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    execution = lifecycle[2]
    stream = _archive_uncompressed(lifecycle, lifecycle[1])
    come_back_to_life(execution)
    stop = execution.stop_container

    def write_and_stop(container_id: str) -> None:
        _archive(stream).write_bytes(b"from the agent")
        stop(container_id)

    monkeypatch.setattr(execution, "stop_container", write_and_stop)

    [compress] = _start_again(lifecycle, stored_session)
    compress()

    assert _archive(stream).read_bytes() == b"from the agent"
    assert stream.read_bytes() == LOG


def test_a_log_waits_while_its_container_still_runs(
    lifecycle: Lifecycle, stored_session: StoredSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    execution = lifecycle[2]
    stream = _archive_uncompressed(lifecycle, lifecycle[1])
    come_back_to_life(execution)

    def refuse(_: str) -> None:
        raise RuntimeError("the container did not stop")

    with monkeypatch.context() as patch:
        patch.setattr(execution, "stop_container", refuse)
        assert _start_again(lifecycle, stored_session) == []
    assert stream.read_bytes() == LOG

    assert len(_start_again(lifecycle, stored_session)) == 1


def test_a_leftover_log_waits_for_a_recovery_that_podman_answers_to_the_end(
    lifecycle: Lifecycle, stored_session: StoredSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    execution = lifecycle[2]
    stream = _archive_uncompressed(lifecycle, lifecycle[1])
    clean_up = ContainerCleanup.stop_unneeded

    def clean_up_and_go_away(cleanup: ContainerCleanup) -> None:
        clean_up(cleanup)
        execution.available = False

    with monkeypatch.context() as patch:
        patch.setattr(ContainerCleanup, "stop_unneeded", clean_up_and_go_away)
        with pytest.raises(NodeUnavailableError):
            _start_again(lifecycle, stored_session)
    assert log_readers(lifecycle[0]) == []
    assert stream.read_bytes() == LOG

    execution.available = True
    [compress] = _start_again(lifecycle, stored_session)
    compress()

    assert gzip.decompress(_archive(stream).read_bytes()) == LOG


def test_the_log_of_a_session_that_is_not_archived_is_left_alone(
    lifecycle: Lifecycle, stored_session: StoredSession
) -> None:
    service, session, _, _, _ = lifecycle
    stream = _run(lifecycle, session, archive=False)
    assert service.get_session(session.id).state is SessionState.COMPLETED

    assert _start_again(lifecycle, stored_session) == []

    assert stream.read_bytes() == LOG


def test_a_session_archived_during_the_start_is_left_to_the_next_start(
    lifecycle: Lifecycle, stored_session: StoredSession
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    log_readers(service).clear()
    stream = service.artifact_directory(session.id) / "stream.jsonl"
    stream.write_bytes(b"")
    blocker = stream.with_name("stream.jsonl.gz.tmp")
    blocker.mkdir()
    execution.lines = ["id\n", "done\n"]
    execution.running = False

    assert _start_again(lifecycle, stored_session) == []
    assert service.consume_logs(session.id).state is SessionState.COMPLETED
    archive_now(service, session.id)
    assert stream.exists()

    blocker.rmdir()
    assert len(_start_again(lifecycle, stored_session)) == 1


def test_a_bad_log_does_not_hold_back_the_next_one(lifecycle: Lifecycle) -> None:
    service, session, _, _, _ = lifecycle
    second = younger(session)
    bad = _archive_uncompressed(lifecycle, session)
    good = _archive_uncompressed(lifecycle, second)
    outside = bad.rename(bad.parents[2] / "outside")
    bad.symlink_to(outside)

    service.logs.compress_left_over([session.id, second.id])
    [compress] = log_readers(service)
    compress()

    assert gzip.decompress(_archive(good).read_bytes()) == LOG
    assert bad.is_symlink()
    assert not _archive(bad).exists()
    assert outside.read_bytes() == LOG


@pytest.mark.parametrize("name", ["notes", "00000000-0000-4000-8000-000000000000"])
def test_a_folder_of_no_session_does_not_stop_the_start(
    lifecycle: Lifecycle, stored_session: StoredSession, name: str
) -> None:
    stream = lifecycle[0].host.storage.artifacts / name / "stream.jsonl"
    stream.parent.mkdir()
    stream.write_bytes(LOG)

    assert _start_again(lifecycle, stored_session) == []

    assert stream.read_bytes() == LOG
