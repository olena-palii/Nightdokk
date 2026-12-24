import hashlib
import shutil
from pathlib import Path
from uuid import UUID, uuid4

from demo.fakes import NOW, FakeClock, FakeExecutionNode
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository, SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import ConfigSnapshot, Project, Session
from nightdokk.core.state_machine import SessionState

_GIT_BIN = shutil.which("git")
assert _GIT_BIN is not None
GIT: str = _GIT_BIN

type Lifecycle = tuple[
    SessionService, Session, FakeExecutionNode, FakeClock, SqliteTokenUsageRepository
]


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


def session_like(session: Session, **fields: object) -> Session:
    return Session.model_validate({**dict(session), **fields})


def open_question(service: SessionService, session_id: UUID) -> int:
    question = service.get_session(session_id).question_id
    assert question is not None
    return question
