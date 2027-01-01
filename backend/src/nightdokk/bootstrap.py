import argparse
import asyncio
import logging
import os
import shutil
import signal
import sys
from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from functools import partial
from pathlib import Path
from threading import Event, Thread
from uuid import NAMESPACE_URL, uuid5

from fastapi import FastAPI
from starlette.types import Lifespan

from nightdokk import __version__
from nightdokk.adapters import env, gitleaks
from nightdokk.adapters.clock import SystemClock
from nightdokk.adapters.code_repository import GitCodeRepository
from nightdokk.adapters.connection import TlsConnection
from nightdokk.adapters.env import DatabaseFiles
from nightdokk.adapters.host import LocalHost, SleepGuard
from nightdokk.adapters.lan import LinkSocket, NoHomeNetworkError, home_address, when_stdin_closes
from nightdokk.adapters.on_github import on_github
from nightdokk.adapters.podman import LocalPodmanNode, image_is_old
from nightdokk.adapters.podman_stats import PodmanContainerLoad
from nightdokk.adapters.providers.antigravity import AntigravityProvider
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.adapters.providers.codex import CodexProvider
from nightdokk.adapters.sqlite.catalog import (
    SqliteNodeRepository,
    SqliteProjectRepository,
    SqliteSnapshotRepository,
    register_local_node,
)
from nightdokk.adapters.sqlite.database import Database, lock_database
from nightdokk.adapters.sqlite.known_database import (
    UnknownMigrationsError,
    refuse_unknown_migrations,
)
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sessions import (
    SqliteActionRepository,
    SqliteArtifactRepository,
    SqliteEventRepository,
    SqliteSessionRepository,
)
from nightdokk.adapters.sqlite.sign_ins import SqliteSignInRepository
from nightdokk.adapters.sqlite.update_state import UpdateState, installed_version
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository, SqliteTokenUsageRepository
from nightdokk.adapters.update_command import NodeUpdateCommand
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.adapters.web_build import build_pages, built_site_of, newer_pages_for_devices
from nightdokk.api.limits import build_limits_router
from nightdokk.api.nodes import build_nodes_router
from nightdokk.api.projects import build_projects_router
from nightdokk.api.queue import build_queue_router
from nightdokk.api.routes import build_api_router, create_fastapi_app
from nightdokk.api.runs import build_runs_router
from nightdokk.api.sessions import SessionApi, build_sessions_router
from nightdokk.api.sign_ins import build_sign_ins_router
from nightdokk.app.background import (
    BackgroundLoop,
    Beside,
    Jobs,
    KeepAwake,
    KeepChecking,
    KeepReadingLimits,
)
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.catalog import CatalogService
from nightdokk.app.check_logs import read_check_log
from nightdokk.app.connections import ConnectionWatch
from nightdokk.app.health import HealthService
from nightdokk.app.limit_reader import LimitReader, LimitSource
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.node_gate import NodeGate
from nightdokk.app.node_watch import Heartbeat, NodeWatch
from nightdokk.app.orchestrator_runner import (
    OrchestratorRepositories,
    OrchestratorRunner,
    Placement,
    StepHooks,
)
from nightdokk.app.projects import InvalidProjectPathError, ProjectService
from nightdokk.app.queue_gate import QueueGate
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.retention import RetentionPolicy, RetentionService
from nightdokk.app.run_starts import RunStarter
from nightdokk.app.runs import RunService
from nightdokk.app.session_host import SessionHost, SessionStorage, in_thread
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.session_requests import RequestRepositories, SessionRequests
from nightdokk.app.sessions import SessionService
from nightdokk.core.connection import AwakeClockPort, ConnectionPort
from nightdokk.core.container_load import ContainerLoadPort
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.ports import (
    DuplicateProjectNameError,
    ExecutionNodePort,
    PageVersionReader,
    ProviderPort,
)
from nightdokk.core.pull_requests import Remotes
from nightdokk.core.run_capacity import MAX_WORKING_RUNS
from nightdokk.features.analytics import feature as analytics
from nightdokk.features.doctor import feature as doctor
from nightdokk.features.installation import feature as installation
from nightdokk.features.issues import feature as issues
from nightdokk.features.local_checks import feature as local_checks
from nightdokk.features.prototype_link import feature as prototype_link
from nightdokk.features.pull_requests import feature as pull_requests
from nightdokk.features.remote_access import feature as remote_access
from nightdokk.features.request_answers import feature as request_answers
from nightdokk.features.request_checks import feature as request_checks
from nightdokk.features.request_comments import feature as request_comments
from nightdokk.features.request_merges import feature as request_merges
from nightdokk.features.resource_usage import feature as resource_usage
from nightdokk.features.run_copies import feature as run_copies
from nightdokk.features.settings import feature as settings
from nightdokk.features.update_try import feature as update_try
from nightdokk.features.updates import feature as updates
from nightdokk.server import DockServer

_CODE_FOLDER = Path(__file__).resolve().parents[3]


@dataclass(frozen=True)
class SessionRuntime:
    execution: ExecutionNodePort
    providers: Mapping[str, ProviderPort]
    connection: ConnectionPort
    storage: SessionStorage
    image: str
    clock: AwakeClockPort
    home: Path
    code: Path | None = None
    update_command: installation.UpdateCommand | None = None
    image_is_old: Callable[[], bool] = lambda: False
    page_version: PageVersionReader | None = None
    installed: Path | None = None
    keep_awake: Callable[[bool], None] = lambda _: None
    container_load: ContainerLoadPort | None = None
    limit_source: LimitSource | None = None
    remotes: Remotes | None = None
    secrets: gitleaks.Gitleaks | None = None


_logger = logging.getLogger(__name__)
_STOP_WAIT = timedelta(seconds=60)
_RESTART_EXIT_CODE = 75
_FIRST_RECOVERY_SECONDS = 10


def _lifespan(
    database: Database,
    service: SessionService,
    jobs: BackgroundLoop,
    beside: tuple[Beside, ...],
) -> Lifespan[FastAPI]:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        stopped, tried_to_recover = Event(), Event()
        thread = Thread(target=jobs.run, args=(stopped, tried_to_recover), daemon=True)
        thread.start()
        guards = [Thread(target=loop.run, args=(stopped,), daemon=True) for loop in beside]
        for guard in guards:
            guard.start()
        await asyncio.to_thread(tried_to_recover.wait, _FIRST_RECOVERY_SECONDS)
        try:
            yield
        finally:
            service.starts.stop(_STOP_WAIT.total_seconds())
            stopped.set()
            if not await asyncio.to_thread(service.starts.wait):
                _logger.warning("Sessions were still being prepared when the stop deadline passed")
            for guard in guards:
                await asyncio.to_thread(guard.join)
            database.close()

    return lifespan


def _register_home(projects: ProjectService, home: Path) -> None:
    try:
        projects.ensure_project("Nightdokk", home)
    except (InvalidProjectPathError, DuplicateProjectNameError, OSError):
        _logger.exception("Nightdokk could not register its own repository as a project")


def _migrated(database: DatabaseFiles) -> Database:
    db = Database(database.path)
    db.copy_before_update(database.backups)
    db.migrate()
    return db


def _compose(
    *,
    flags: FeatureFlags,
    database: DatabaseFiles,
    git_binary: Path,
    runtime: SessionRuntime,
) -> tuple[FastAPI, SessionService]:
    db = _migrated(database)
    clock = runtime.clock
    nodes = SqliteNodeRepository(db)
    node_id = register_local_node(db, clock.now())
    for directory in (runtime.storage.workspaces, runtime.storage.artifacts):
        directory.mkdir(parents=True, exist_ok=True)
    projects = SqliteProjectRepository(db)
    execution = NodeGate(runtime.execution)
    connections = ConnectionWatch(runtime.connection, runtime.providers, clock, in_thread)
    host = SessionHost(
        execution, GitVcsAdapter(git_binary), clock, runtime.storage, in_thread, connections
    )
    limits = SqliteLimitRepository(db)
    sessions = SqliteSessionRepository(db)
    usage = SqliteTokenUsageRepository(db)
    copies = run_copies.build(db, runtime.remotes, clock)
    requested = pull_requests.build(db, runtime.remotes, clock, request_comments.of_runs(db))
    repositories = SessionRepositories(
        sessions=sessions,
        events=SqliteEventRepository(db),
        actions=SqliteActionRepository(db),
        usage=usage,
        limits=limits,
        artifacts=SqliteArtifactRepository(db),
        projects=projects,
        sign_ins=SqliteSignInRepository(db),
        copy_for_run=copies.copy_for_run,
    )
    service = SessionService(
        repositories=repositories,
        host=host,
        providers=runtime.providers,
        image=runtime.image,
    )
    snapshots = SqliteSnapshotRepository(db)
    branches = BranchFetcher(
        repositories=repositories, host=host, environment=os.environ, secrets=runtime.secrets
    )
    reconciler = StartupReconciler(service, execution)
    home = runtime.home.resolve()
    gate = QueueGate(host, repositories, service.sign_ins, runtime.image)
    runner = OrchestratorRunner(
        repositories=OrchestratorRepositories(
            runs=SqliteOrchestratorRepository(db), snapshots=snapshots, projects=projects
        ),
        sessions=service,
        placement=Placement(node_id, MAX_WORKING_RUNS, gate),
        hooks=StepHooks(
            branches.fetch_once,
            partial(read_check_log, host.storage.artifacts),
            local_checks.run_is_checked(db, home),
            requested.requests,
            copies.source,
        ),
    )
    retention = RetentionService(
        repository=SqliteRetentionRepository(db),
        branches=branches,
        host=host,
        policy=RetentionPolicy(backups=database.backups),
    )
    node = NodeWatch(execution, Heartbeat(nodes, node_id, runtime.execution, clock))
    checks = local_checks.build(
        db,
        local_checks.CheckWiring(host, service.starts, runtime.image, node_id, home),
    )
    jobs = BackgroundLoop(
        clock,
        Jobs(
            recover=partial(execution.recover, reconciler.reconcile),
            scheduler=LimitScheduler(service, clock),
            node=node,
            keep_database=retention.run,
            fetch_branches=branches.tick,
            advance_workflows=runner.tick,
            run_checks=checks.tick,
            remove_containers=reconciler.cleanup.remove_finished,
            stop_containers=reconciler.cleanup.stop_unneeded,
            carry_out_actions=service.waiting_actions.carry_out_waiting,
        ),
    )
    project_service = ProjectService(projects=projects, vcs=host.vcs, clock=clock)
    _register_home(project_service, home)
    runs = RunService(SqliteRunRepository(db), sessions, usage, node)
    requests = SessionRequests(
        service, RequestRepositories(projects, snapshots), node_id, execution
    )
    catalog = CatalogService(nodes, limits)
    routers = [
        build_api_router(HealthService(version=__version__, flags=flags)),
        build_projects_router(project_service),
        build_sessions_router(SessionApi(service, requests, runs)),
        build_runs_router(runs, RunStarter(runner, projects, home), runner),
        build_queue_router(lambda: () if node.down else runner.queue_holds),
        build_limits_router(catalog),
        build_sign_ins_router(service.sign_ins),
        build_nodes_router(catalog),
        request_answers.router(db, clock),
    ]
    beside = (
        *copies.beside,
        *requested.beside,
        *request_checks.build(db, runtime.remotes, runtime.storage.artifacts, clock),
        *request_merges.build(db, runtime.remotes, clock),
        *request_comments.build(db, runtime, clock, os.environ),
        *((runtime.secrets,) if runtime.secrets is not None else ()),
        KeepAwake(sessions, node, runtime.keep_awake),
        KeepChecking(service, connections),
        KeepReadingLimits(LimitReader(repositories, host, runtime.limit_source)),
    )
    app = create_fastapi_app(
        __version__,
        routers,
        lifespan=_lifespan(db, service, jobs, beside),
    )
    analytics.install(app, db)
    issues.install(app, db, clock)

    def working() -> bool:
        return sessions.has_working_session() and not node.down

    resource_usage.install(app, db, runtime.container_load, working)
    settings.install(app, db, retention)
    remote_access.install(
        app,
        db,
        remote_access.RemoteAccessWiring(
            clock,
            home_address,
            lambda folder: build_pages(folder, lambda: service.starts.stopping),
            lambda: service.starts.stop(_STOP_WAIT.total_seconds()),
            built_site=built_site_of(runtime.installed),
            newer_pages=lambda: newer_pages_for_devices(runtime.page_version),
        ),
    )
    code = None if runtime.code is None else GitCodeRepository(git_binary, runtime.code)
    npm_start = updates.NpmStart(env.load_start_scripts_from_env(os.environ), runtime.page_version)
    version = updates.UpdateService(code, clock, npm_start, lambda: service.starts.stopping)
    updates.install(app, version)
    commit_of_folder = None if code is None else code.commit
    is_checkout = runtime.home == runtime.code
    running = installation.RunningVersion(
        version.backend_commit, commit_of_folder, version.status, runtime.image_is_old, is_checkout
    )
    code_in = partial(GitCodeRepository, git_binary)
    installation.install(app, runtime.update_command, running, code_in)
    return app, service


def build_app(
    *,
    flags: FeatureFlags,
    database: DatabaseFiles,
    git_binary: Path,
    runtime: SessionRuntime,
) -> FastAPI:
    app, _ = _compose(flags=flags, database=database, git_binary=git_binary, runtime=runtime)
    return app


def _compose_from_env(*, only_known_database: bool = False) -> tuple[FastAPI, SessionService]:
    home = env.load_project_folder_from_env(_CODE_FOLDER)
    database = env.database_files_from_env()
    git_binary = shutil.which("git")
    if git_binary is None:
        raise RuntimeError("git binary not found on PATH")
    podman_binary = shutil.which("podman")
    if podman_binary is None:
        raise RuntimeError("podman binary not found on PATH")
    podman = Path(podman_binary)
    image = env.required("NIGHTDOKK_SESSION_IMAGE")
    database_path = database.path
    lock_database(database_path)
    if only_known_database:
        refuse_unknown_migrations(database_path)

    instance_id = uuid5(NAMESPACE_URL, database_path.as_uri())
    limits = env.load_podman_limits_from_env(os.environ)
    node = LocalPodmanNode(podman, instance_id, limits=limits)
    providers = {
        "claude": ClaudeProvider("claude"),
        "codex": CodexProvider("codex"),
        "antigravity": AntigravityProvider("agy"),
    }
    git = Path(git_binary)
    return _compose(
        flags=env.load_feature_flags_from_env(),
        database=database,
        git_binary=git,
        runtime=SessionRuntime(
            execution=node,
            limit_source=LimitSource(node, providers, image),
            providers=providers,
            connection=TlsConnection(),
            storage=SessionStorage(
                database_path.parent / "sessions",
                database_path.parent / "artifacts",
                max_events=10_000,
                max_stream_bytes=64 * 1024 * 1024,
            ),
            image=image,
            clock=SystemClock(),
            home=home,
            code=_CODE_FOLDER,
            update_command=NodeUpdateCommand(_CODE_FOLDER)
            if os.environ.get("NIGHTDOKK_UPDATES") == "on"
            else None,
            image_is_old=partial(image_is_old, podman, image, doctor.image_label(_CODE_FOLDER)),
            page_version=UpdateState.reader(os.environ, _CODE_FOLDER, home),
            installed=installed_version(os.environ, _CODE_FOLDER),
            keep_awake=SleepGuard(sys.platform).hold,
            container_load=PodmanContainerLoad(podman, instance_id, limits),
            remotes=on_github(git, database_path.parent / "projects"),
            secrets=gitleaks.Gitleaks(LocalHost().run_until, _CODE_FOLDER / gitleaks.INSTALLER),
        ),
    )


def build_app_from_env() -> FastAPI:
    app, _ = _compose_from_env()
    return app


def start_headers() -> list[tuple[str, str]]:
    return [("x-nightdokk-start", os.environ.get("NIGHTDOKK_START", ""))]


def _doctor(options: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="nightdokk doctor")
    parser.add_argument("--backend-port", type=int, required=True)
    parser.add_argument("--frontend-port", type=int, required=True)
    parser.add_argument("--json", action="store_true")
    arguments = parser.parse_args(options)
    env.load_project_folder_from_env(_CODE_FOLDER)
    database = env.database_files_from_env()
    setup = doctor.DoctorSetup(
        database=database.path,
        backups=database.backups,
        image=env.required("NIGHTDOKK_SESSION_IMAGE"),
        repository=_CODE_FOLDER,
        backend_port=arguments.backend_port,
        frontend_port=arguments.frontend_port,
        platform=sys.platform,
        session_memory_mb=env.load_podman_limits_from_env(os.environ).memory_mb,
    )
    return doctor.run(LocalHost(), SystemClock(), setup, as_json=arguments.json)


def _prototype_link(options: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="nightdokk prototype-link")
    parser.add_argument("--links", type=Path, required=True)
    parser.add_argument("--site", type=Path)
    arguments = parser.parse_args(options)
    links = LinkSocket(arguments.links)
    if arguments.site is None:
        return prototype_link.ask(links)
    try:
        address = home_address()
    except NoHomeNetworkError as exc:
        print(f"Cannot share the prototype. {exc}.", file=sys.stderr)
        return 1
    share = prototype_link.PrototypeShare(arguments.site, address, SystemClock())
    return prototype_link.run(share, links, when_stdin_closes)


def main() -> None:
    if sys.argv[1:2] == ["doctor"]:
        sys.exit(_doctor(sys.argv[2:]))
    if sys.argv[1:2] == ["prototype-link"]:
        sys.exit(_prototype_link(sys.argv[2:]))
    if sys.argv[1:] == ["update-try"]:
        copy = env.database_files_from_env()
        trial = update_try.Trial(copy.path, lambda: _migrated(copy).close(), build_app_from_env)
        sys.exit(update_try.run(trial, when_stdin_closes))
    if sys.argv[1:2] == ["update-kinds"]:
        return updates.print_kinds_since(GitCodeRepository(Path("git"), _CODE_FOLDER), sys.argv[2])
    parser = argparse.ArgumentParser(prog="nightdokk")
    parser.add_argument("--host", required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--stop-seconds", type=int, default=int(_STOP_WAIT.total_seconds()))
    parser.add_argument("--only-known-database", action="store_true")
    arguments = parser.parse_args()
    try:
        app, sessions = _compose_from_env(only_known_database=arguments.only_known_database)
    except UnknownMigrationsError as error:
        sys.exit(str(error))
    server = DockServer(app, sessions, arguments, start_headers())
    signal.signal(signal.SIGUSR1, server.restart)
    server.run()
    if server.restart_requested:
        sys.exit(_RESTART_EXIT_CODE)
