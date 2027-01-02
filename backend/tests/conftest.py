import os
import subprocess
from collections.abc import Iterator
from contextlib import ExitStack
from pathlib import Path
from uuid import uuid4

import pytest
from hypothesis import settings

from demo.fakes import FakeClock, FakeConnections, FakeExecutionNode, FakeProvider
from executor_process import (
    CopiesThroughExecutor,
    ExecutorProcess,
    GhProgram,
    GitHubThroughExecutor,
    PushThroughExecutor,
    VcsThroughExecutor,
    running_executor,
    running_executor_with_gh,
)
from fake_gh import Gh, GitHubOf
from leftovers import watched
from nightdokk.adapters.github import GitHubCli
from nightdokk.adapters.podman import LocalPodmanNode, PodmanLimits
from nightdokk.adapters.podman_commands import PodmanCommands
from nightdokk.adapters.project_copies import GitProjectCopies
from nightdokk.adapters.push import GitPush
from nightdokk.adapters.session_files import LocalSessionFiles
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.app.session_host import SessionHost, SessionStorage
from nightdokk.app.sessions import SessionService
from nightdokk.core.models import Session
from nightdokk.core.ports import VcsPort
from nightdokk.core.pull_requests import CopyPort, GitHubPort, PushPort
from podman_program import INSTANCE, NO_DISK_GUARD, NodeOf, PodmanNode, node_through_executor
from support import GIT, Jobs, Lifecycle, create_session, session_repositories

PROPERTY_PROFILES = {"quick": (10, 10), "normal": (100, 50), "deep": (5000, 100)}

for name, (examples, steps) in PROPERTY_PROFILES.items():
    settings.register_profile(
        name, max_examples=examples, stateful_step_count=steps, deadline=None, print_blob=True
    )
settings.load_profile(os.environ.get("PROPERTY_PROFILE", "normal"))


@pytest.fixture(scope="session", autouse=True)
def no_process_left_behind(tmp_path_factory: pytest.TempPathFactory) -> Iterator[None]:
    with watched(tmp_path_factory.getbasetemp()):
        yield


@pytest.fixture(params=["direct", "through the executor"])
def vcs(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[VcsPort]:
    if request.param == "direct":
        yield GitVcsAdapter(Path("git"))
        return
    with running_executor(tmp_path / "data") as executor:
        yield VcsThroughExecutor(executor)


@pytest.fixture(params=["direct", "through the executor"])
def remote_git(
    request: pytest.FixtureRequest, tmp_path: Path
) -> Iterator[tuple[PushPort, CopyPort]]:
    if request.param == "direct":
        yield GitPush(Path(GIT)), GitProjectCopies(Path(GIT))
        return
    with running_executor(tmp_path) as executor:
        yield PushThroughExecutor(executor), CopiesThroughExecutor(executor)


@pytest.fixture(scope="session")
def executor_with_gh(
    tmp_path_factory: pytest.TempPathFactory,
) -> Iterator[tuple[ExecutorProcess, GhProgram]]:
    with running_executor_with_gh(tmp_path_factory.mktemp("gh")) as running:
        yield running


@pytest.fixture(params=["direct", "through the executor"])
def github_of(request: pytest.FixtureRequest) -> GitHubOf:
    if request.param == "direct":
        return GitHubCli
    executor, program = request.getfixturevalue("executor_with_gh")

    def through_the_executor(gh: Gh) -> GitHubPort:
        program.will_say(gh.answers)
        gh.read_commands = program.commands
        return GitHubThroughExecutor(executor)

    return through_the_executor


@pytest.fixture(params=["direct", "through the executor"])
def node_of(
    request: pytest.FixtureRequest, tmp_path_factory: pytest.TempPathFactory
) -> Iterator[NodeOf]:
    with ExitStack() as running:

        def start(commands: PodmanCommands, limits: PodmanLimits = NO_DISK_GUARD) -> PodmanNode:
            if request.param == "direct":
                podman = Path("/configured/podman")
                return LocalPodmanNode(podman, INSTANCE, limits=limits, commands=commands)
            data = tmp_path_factory.mktemp("data")
            return running.enter_context(node_through_executor(commands, data, limits))

        yield start


@pytest.fixture
def stored_session(tmp_path: Path) -> tuple[Database, Session]:
    db = Database(tmp_path / "test.db")
    db.migrate()
    return db, create_session(db, tmp_path)


@pytest.fixture
def lifecycle(
    stored_session: tuple[Database, Session],
    tmp_path: Path,
) -> Lifecycle:
    db, previous = stored_session
    project = SqliteProjectRepository(db).get_project(previous.project_id)
    subprocess.run([GIT, "init", "-b", "main", str(project.repo_path)], check=True)
    subprocess.run(
        [
            GIT,
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "initial",
        ],
        cwd=project.repo_path,
        check=True,
    )
    workspaces = tmp_path / "workspaces"
    artifacts = tmp_path / "artifacts"
    workspaces.mkdir()
    artifacts.mkdir()
    execution, clock = FakeExecutionNode(), FakeClock()
    usage = SqliteTokenUsageRepository(db)
    service = SessionService(
        repositories=session_repositories(db),
        host=SessionHost(
            execution=execution,
            vcs=GitVcsAdapter(Path(GIT)),
            files=LocalSessionFiles(workspaces, artifacts),
            clock=clock,
            storage=SessionStorage(workspaces, artifacts, 30, 64),
            spawn=Jobs(),
            connections=FakeConnections(),
        ),
        providers={"codex": FakeProvider()},
        image="test-image",
    )
    identifier = uuid4()
    session = previous.validated_copy(id=identifier, branch_name=f"nightdokk/{identifier}")
    return service, session, execution, clock, usage
