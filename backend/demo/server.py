import base64
import os
import shutil
import subprocess
from collections.abc import Iterator
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import uvicorn
from fastapi import FastAPI

from demo.fakes import FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.clock import SystemClock
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteArtifactRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import (
    DatabaseFiles,
    SessionRuntime,
    build_app,
    start_headers,
)
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import Artifact, Project, ProjectTheme

SCREENSHOT = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jNn0AAAAASUVORK5CYII="
)
WORKTREE_MARKER = "feature-smoke.txt"


class SmokeExecutionNode(FakeExecutionNode):
    def __init__(self, artifacts: SqliteArtifactRepository) -> None:
        super().__init__()
        self.artifacts = artifacts

    def stream_logs(self, container_id: str) -> Iterator[str]:
        spec = self.launched[int(container_id) - 1]
        if (
            spec.command[-1] == "Read the worktree"
            and not (spec.workspace / WORKTREE_MARKER).is_file()
        ):
            raise RuntimeError("The session did not clone the selected smoke worktree")
        yield "id\n"
        yield "progress\n"
        if spec.command[-1] == "Wait for my reply":
            yield "wait\n"
            return
        if spec.command[-1] == "Capture a screenshot":
            name = "capture.png"
            (spec.artifacts / name).write_bytes(SCREENSHOT)
            self.artifacts.add_artifact(
                Artifact(
                    id=uuid4(),
                    session_id=spec.session_id,
                    direction="agent_output",
                    relative_path=name,
                    mime_type="image/png",
                    size_bytes=len(SCREENSHOT),
                    created_at=SystemClock().now(),
                )
            )
        yield "done\n"


def _seed_repository(git: Path, repo: Path, root: Path) -> None:
    worktree = root / "smoke-worktree"
    commit = [git, "-c", "user.name=Smoke", "-c", "user.email=smoke@example.com", "commit"]
    subprocess.run([git, "init", "-b", "main", repo], check=True, capture_output=True)
    subprocess.run(
        [*commit, "--allow-empty", "-m", "Initialize smoke repository"],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    subprocess.run(
        [git, "worktree", "add", "-b", "feature/smoke", worktree],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    (worktree / WORKTREE_MARKER).write_text("Smoke worktree\n", encoding="utf-8")
    subprocess.run([git, "add", WORKTREE_MARKER], cwd=worktree, check=True, capture_output=True)
    subprocess.run(
        [*commit, "-m", "Add worktree marker"], cwd=worktree, check=True, capture_output=True
    )


def _seed_projects(repo: Path, database: Database) -> None:
    projects = SqliteProjectRepository(database)
    for name, accent in (("Alpha", "#20a890"), ("Beta", "#9d70ff")):
        projects.create_project(
            Project(
                id=uuid4(),
                name=name,
                repo_path=repo,
                theme=ProjectTheme(accent_color=accent, background_style="tint"),
                created_at=SystemClock().now(),
            )
        )


def build_demo(git: Path, root: Path) -> FastAPI:
    database = Database(root / "dock.db")
    repo = root / "repo"
    _seed_repository(git, repo, root)
    app = build_app(
        flags=FeatureFlags(audio_notifications=False),
        database=DatabaseFiles(root / "dock.db"),
        git_binary=git,
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=SmokeExecutionNode(SqliteArtifactRepository(database)),
            providers={"codex": FakeProvider(), "claude": FakeProvider()},
            storage=SessionStorage(root / "sessions", root / "artifacts", 100, 4096),
            image="smoke-test",
            clock=SystemClock(),
            home=repo,
        ),
    )
    _seed_projects(repo, database)
    return app


def main() -> None:
    git_path = shutil.which("git")
    if git_path is None:
        raise RuntimeError("git is required for the Playwright smoke backend")
    with TemporaryDirectory(prefix="nightdokk-playwright-") as directory:
        app = build_demo(Path(git_path), Path(directory).resolve())
        uvicorn.run(
            app,
            host="127.0.0.1",
            port=int(os.environ.get("NIGHTDOKK_BACKEND_PORT", "8000")),
            headers=start_headers(),
        )


if __name__ == "__main__":
    main()
