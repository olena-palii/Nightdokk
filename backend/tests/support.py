import hashlib
import shutil
import sqlite3
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from threading import Event, Thread, current_thread
from uuid import UUID, uuid4

import pytest

from demo.fakes import NOW, FakeClock, FakeExecutionNode, FakeProvider
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository, SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import (
    SqliteActionRepository,
    SqliteArtifactRepository,
    SqliteEventRepository,
    SqliteSessionRepository,
)
from nightdokk.adapters.sqlite.sign_ins import SqliteSignInRepository
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository, SqliteTokenUsageRepository
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.session_turns import Outlasts, SessionTurns
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import (
    BlockedHost,
    ConfigSnapshot,
    NetworkBlockedPayload,
    Project,
    Session,
)
from nightdokk.core.ports import ContainerSpec
from nightdokk.core.state_machine import SessionState

_GIT_BIN = shutil.which("git")
assert _GIT_BIN is not None
GIT: str = _GIT_BIN

type Lifecycle = tuple[
    SessionService, Session, FakeExecutionNode, FakeClock, SqliteTokenUsageRepository
]

BLOCKED = NetworkBlockedPayload(hosts=(BlockedHost(host="example.com", count=1),), more_hosts=0)


def create_session(db: Database, tmp_path: Path) -> Session:
    project = Project(id=uuid4(), name="demo", repo_path=tmp_path, created_at=NOW)
    SqliteProjectRepository(db).create_project(project)
    snapshot = SqliteSnapshotRepository(db).save_or_get_snapshot(
        ConfigSnapshot(
            id=uuid4(),
            kind="session",
            sha256=hashlib.sha256(b"{}").hexdigest(),
            payload_json="{}",
            created_at=NOW,
        )
    )
    node_id, session_id = uuid4(), uuid4()
    with db.connect() as conn, conn:
        conn.execute(
            """
            INSERT INTO nodes (id, name, transport, capabilities_json, status, created_at)
            VALUES (?, 'local', 'local', '["cpu"]', 'online', ?)
            """,
            (str(node_id), NOW.isoformat()),
        )
    session = Session(
        id=session_id,
        node_id=node_id,
        project_id=project.id,
        snapshot_id=snapshot.id,
        title="Demo",
        provider="codex",
        agent="coder",
        mode="autonomous",
        state=SessionState.QUEUED,
        source_ref="main",
        branch_name=f"nightdokk/{session_id}",
        created_at=NOW,
        updated_at=NOW,
    )
    SqliteSessionRepository(db).create_session(session, ("before", "before"))
    return session


def session_repositories(db: Database) -> SessionRepositories:
    return SessionRepositories(
        sessions=SqliteSessionRepository(db),
        events=SqliteEventRepository(db),
        actions=SqliteActionRepository(db),
        usage=SqliteTokenUsageRepository(db),
        limits=SqliteLimitRepository(db),
        artifacts=SqliteArtifactRepository(db),
        projects=SqliteProjectRepository(db),
        sign_ins=SqliteSignInRepository(db),
    )


def session_like(session: Session, **fields: object) -> Session:
    return Session.model_validate({**dict(session), **fields})


def younger(session: Session) -> Session:
    identifier = uuid4()
    created = session.created_at + timedelta(seconds=1)
    return session.validated_copy(
        id=identifier,
        branch_name=f"nightdokk/{identifier}",
        created_at=created,
        updated_at=created,
    )


def open_question(service: SessionService, session_id: UUID) -> int:
    question = service.get_session(session_id).question_id
    assert question is not None
    return question


@contextmanager
def database_refuses(*states: SessionState) -> Generator[None]:
    update = SqliteSessionRepository.update_session

    def refuse(repository: SqliteSessionRepository, session: Session) -> None:
        if session.state in states:
            raise sqlite3.OperationalError("database is locked")
        update(repository, session)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(SqliteSessionRepository, "update_session", refuse)
        yield


class Jobs:
    def __init__(self) -> None:
        self.waiting: list[Callable[[], None]] = []

    def __call__(self, job: Callable[[], None]) -> None:
        self.waiting.append(job)


def log_readers(service: SessionService) -> list[Callable[[], None]]:
    jobs = service.host.spawn
    assert isinstance(jobs, Jobs)
    return jobs.waiting


def come_back_to_life(execution: FakeExecutionNode) -> None:
    execution.stopped.clear()
    execution.released.clear()
    execution.running = True


def run_jobs(service: SessionService) -> None:
    jobs = log_readers(service)
    while jobs:
        jobs.pop(0)()


def after_a_restart(service: SessionService, database: Database) -> SessionService:
    return SessionService(
        repositories=session_repositories(database),
        host=replace(service.host, turns=SessionTurns()),
        providers={"codex": FakeProvider()},
        image="test-image",
    )


def cancel_now(service: SessionService, session_id: UUID) -> Session:
    service.executor.accept_cancel(session_id)
    return service.executor.carry_out(session_id)


def archive_now(service: SessionService, session_id: UUID) -> Session:
    service.executor.accept_archive(session_id)
    return service.executor.carry_out(session_id)


def before_waiting(monkeypatch: pytest.MonkeyPatch, act: Callable[[], None]) -> None:
    wait = SessionTurns.wait_for_turn

    def act_and_wait(
        turns: SessionTurns, session_id: UUID, ready: Callable[[], bool], outlasts: Outlasts
    ) -> None:
        act()
        wait(turns, session_id, ready, outlasts)

    monkeypatch.setattr(SessionTurns, "wait_for_turn", act_and_wait)


def after_the_last_look(spec: ContainerSpec, happens: Callable[[], None]) -> ContainerSpec:
    def may_start() -> bool:
        allowed = spec.may_start()
        happens()
        return allowed

    return replace(spec, may_start=may_start)


class CancelDuringLaunch:
    def __init__(
        self, service: SessionService, execution: FakeExecutionNode, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        self._service = service
        self._waiting = Event()
        self._start = execution.start_container
        self.refused: list[RuntimeError] = []
        self.thread = Thread()
        before_waiting(monkeypatch, self._signal)
        monkeypatch.setattr(execution, "start_container", self._cancel_and_start)

    def _signal(self) -> None:
        if current_thread() is self.thread:
            self._waiting.set()

    def _cancel(self, session_id: UUID) -> None:
        try:
            cancel_now(self._service, session_id)
        except RuntimeError as exc:
            self.refused.append(exc)

    def _cancel_and_start(self, spec: ContainerSpec) -> str:
        return self._start(after_the_last_look(spec, lambda: self._cancel_beside(spec.session_id)))

    def _cancel_beside(self, session_id: UUID) -> None:
        self.thread = Thread(target=self._cancel, args=(session_id,))
        self.thread.start()
        assert self._waiting.wait(5)
        assert self._service.get_session(session_id).state is not SessionState.CANCELLED
