import os
from collections.abc import Callable
from pathlib import Path
from uuid import uuid4

import pytest

from demo.fakes import NOW
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository, SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteArtifactRepository
from nightdokk.app.node_gate import NodeGate
from nightdokk.app.session_requests import (
    ArtifactUnavailableError,
    RequestRepositories,
    SessionRequests,
)
from nightdokk.core.models import Artifact, Session
from support import Lifecycle

SAVED = "reports/week/PLAN.md"


class SavedFile:
    def __init__(self, lifecycle: Lifecycle, database: Database) -> None:
        service, session, execution, *_ = lifecycle
        self._session = service.start(session, "Write a plan")
        self._artifact = Artifact(
            id=uuid4(),
            session_id=session.id,
            direction="agent_output",
            relative_path=SAVED,
            mime_type="text/markdown",
            size_bytes=8,
            created_at=NOW,
        )
        SqliteArtifactRepository(database).add_artifact(self._artifact)
        stored = RequestRepositories(
            SqliteProjectRepository(database), SqliteSnapshotRepository(database)
        )
        self._requests = SessionRequests(service, stored, session.node_id, NodeGate(execution))
        self.folder = execution.launched[0].artifacts
        self.path = self.folder / SAVED
        self.path.parent.mkdir(parents=True)
        self.path.write_bytes(b"the plan")

    def download(self) -> bytes:
        with self._requests.open_artifact(self._session.id, self._artifact.id).content as content:
            return content.read()


def _link_instead_of(path: Path) -> None:
    elsewhere = path.with_name(f"{path.name}-elsewhere")
    path.rename(elsewhere)
    path.symlink_to(elsewhere)


def _link_the_file(saved: SavedFile) -> None:
    _link_instead_of(saved.path)


def _link_its_folder(saved: SavedFile) -> None:
    _link_instead_of(saved.path.parent)


def _link_the_folder_above(saved: SavedFile) -> None:
    _link_instead_of(saved.folder / "reports")


def _link_the_folder_of_the_session(saved: SavedFile) -> None:
    _link_instead_of(saved.folder)


def _put_a_pipe(saved: SavedFile) -> None:
    saved.path.unlink()
    os.mkfifo(saved.path)


def _put_a_folder(saved: SavedFile) -> None:
    saved.path.unlink()
    saved.path.mkdir()


@pytest.mark.parametrize(
    "replace",
    [
        _link_the_file,
        _link_its_folder,
        _link_the_folder_above,
        _link_the_folder_of_the_session,
        _put_a_pipe,
        _put_a_folder,
    ],
)
def test_a_download_opens_only_a_regular_file_and_follows_no_link(
    lifecycle: Lifecycle,
    stored_session: tuple[Database, Session],
    replace: Callable[[SavedFile], None],
) -> None:
    saved = SavedFile(lifecycle, stored_session[0])
    assert saved.download() == b"the plan"

    replace(saved)

    with pytest.raises(ArtifactUnavailableError):
        saved.download()
