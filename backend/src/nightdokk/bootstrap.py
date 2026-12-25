import argparse
import asyncio
import fcntl
import logging
import os
import shutil
import sys
from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Event, Thread
from types import FrameType
from uuid import NAMESPACE_URL, UUID, uuid5

import uvicorn
from fastapi import FastAPI
from starlette.types import Lifespan

from nightdokk import __version__
from nightdokk.adapters.env import load_feature_flags_from_env, load_podman_limits_from_env
from nightdokk.adapters.host import LocalHost
from nightdokk.adapters.lan import LinkSocket, NoHomeNetworkError, home_address, when_stdin_closes
from nightdokk.adapters.podman import LocalPodmanNode
from nightdokk.adapters.providers.antigravity import AntigravityProvider
from nightdokk.adapters.providers.claude import ClaudeProvider
from nightdokk.adapters.providers.codex import CodexProvider
from nightdokk.adapters.sqlite.catalog import (
    SqliteNodeRepository,
    SqliteProjectRepository,
    SqliteSnapshotRepository,
)
from nightdokk.adapters.sqlite.database import Database, lock_file
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.adapters.sqlite.runs import SqliteRunRepository
from nightdokk.adapters.sqlite.sessions import (
    SqliteArtifactRepository,
    SqliteEventRepository,
    SqliteSessionRepository,
)
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository, SqliteTokenUsageRepository
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.adapters.web_build import build_product_pages
from nightdokk.adapters.yaml_loader import load_orchestrator_yaml
from nightdokk.api.limits import build_limits_router
from nightdokk.api.nodes import build_nodes_router
from nightdokk.api.orchestrators import OrchestratorApi, build_orchestrators_router
from nightdokk.api.projects import build_projects_router
from nightdokk.api.routes import build_api_router, create_fastapi_app
from nightdokk.api.runs import build_runs_router
from nightdokk.api.sessions import SessionApi, build_sessions_router
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.catalog import CatalogService
from nightdokk.app.containers import ContainerCleanup
from nightdokk.app.health import HealthService
from nightdokk.app.limits import LimitScheduler, QuotaRefresher
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.orchestrator_requests import WorkflowRequests
from nightdokk.app.orchestrator_runner import (
    OrchestratorRepositories,
    OrchestratorRunner,
    Placement,
    StepHooks,
)
from nightdokk.app.projects import InvalidProjectPathError, ProjectService
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.retention import RetentionPolicy, RetentionService
from nightdokk.app.run_starts import RunStarter
from nightdokk.app.runs import RunService
from nightdokk.app.session_requests import RequestRepositories, SessionRequests
from nightdokk.app.sessions import (
    SessionHost,
    SessionRepositories,
    SessionService,
    SessionStorage,
)
from nightdokk.app.stopping import StoppingError
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.ports import (
    ClockPort,
    DuplicateProjectNameError,
    ExecutionNodePort,
    ProviderPort,
)
from nightdokk.core.run_capacity import MAX_WORKING_RUNS
from nightdokk.features.analytics import feature as analytics
from nightdokk.features.doctor import feature as doctor
from nightdokk.features.issues import feature as issues
from nightdokk.features.local_checks import feature as local_checks
from nightdokk.features.prototype_link import feature as prototype_link
from nightdokk.features.remote_access import feature as remote_access
from nightdokk.features.settings import feature as settings


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(UTC)


@dataclass(frozen=True)
class SessionRuntime:
    execution: ExecutionNodePort
    providers: Mapping[str, ProviderPort]
    storage: SessionStorage
    image: str
    clock: ClockPort
    home: Path


@dataclass(frozen=True)
class DatabaseFiles:
    path: Path
    backup_directory: Path | None = None

    @property
    def backups(self) -> Path:
        if self.backup_directory is not None:
            return self.backup_directory
        return self.path.parent / "backups"


_logger = logging.getLogger(__name__)


def _guarded(job: Callable[[], None], failure: str) -> bool:
    try:
        job()
    except StoppingError:
        _logger.info("Skipped because Nightdokk is stopping: %s", failure)
        return False
    except Exception:
        _logger.exception(failure)
        return False
    return True


_QUOTA_REFRESH = timedelta(minutes=1)
_CONTAINER_CLEANUP = timedelta(hours=1)
_NODE_CHECK = timedelta(seconds=10)
_STOP_WAIT = timedelta(seconds=60)


@dataclass(frozen=True)
class _BackgroundJobs:
    clock: ClockPort
    scheduler: LimitScheduler
    quotas: QuotaRefresher
    branches: BranchFetcher
    runner: OrchestratorRunner
    retention: RetentionService
    containers: ContainerCleanup
    checks: Callable[[], None]
    node: NodeWatch

    def refresh_quotas(self) -> None:
        _guarded(self.quotas.refresh, "Provider quota refresh failed")

    def run(self, stopped: Event) -> None:
        next_retention = self.clock.now()
        next_quotas = self.clock.now() + _QUOTA_REFRESH
        next_cleanup = self.clock.now()
        next_node_check = self.clock.now()
        while not stopped.wait(1):
            if self.clock.now() >= next_node_check:
                _guarded(self.node.check, "Podman check failed")
                next_node_check = self.clock.now() + _NODE_CHECK
            _guarded(self.scheduler.tick, "Limit scheduler tick failed")
            if self.clock.now() >= next_quotas:
                self.refresh_quotas()
                next_quotas = self.clock.now() + _QUOTA_REFRESH
            _guarded(self.branches.tick, "Branch fetch scheduler tick failed")
            _guarded(self.runner.tick, "Orchestrator scheduler tick failed")
            _guarded(self.checks, "Local checks tick failed")
            if self.clock.now() >= next_retention:
                ran = _guarded(self.retention.run, "Retention scheduler tick failed")
                delay = timedelta(days=1) if ran else timedelta(minutes=5)
                next_retention = self.clock.now() + delay
            if self.clock.now() >= next_cleanup:
                _guarded(self.containers.remove_finished, "Container cleanup failed")
                next_cleanup = self.clock.now() + _CONTAINER_CLEANUP


def _lifespan(
    service: SessionService, reconciler: StartupReconciler, jobs: _BackgroundJobs
) -> Lifespan[FastAPI]:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        reconciler.reconcile()
        jobs.refresh_quotas()
        stopped = Event()
        thread = Thread(target=jobs.run, args=(stopped,), daemon=True)
        thread.start()
        try:
            yield
        finally:
            service.starts.stop(_STOP_WAIT.total_seconds())
            stopped.set()
            if not await asyncio.to_thread(service.starts.wait):
                _logger.warning("Sessions were still being prepared when the stop deadline passed")

    return lifespan


def _register_local_node(database: Database, clock: ClockPort) -> UUID:
    node_id = uuid5(NAMESPACE_URL, "nightdokk:local-execution-node")
    with database.write() as conn:
        conn.execute(
            """
            INSERT INTO nodes (id, name, transport, capabilities_json, status, created_at)
            VALUES (?, 'local', 'local', '["cpu","xvfb"]', 'online', ?)
            ON CONFLICT(id) DO NOTHING
            """,
            (str(node_id), clock.now().isoformat()),
        )
    return node_id


def _register_home(projects: ProjectService, home: Path) -> None:
    try:
        projects.ensure_project("Nightdokk", home)
    except (InvalidProjectPathError, DuplicateProjectNameError, OSError):
        _logger.exception("Nightdokk could not register its own repository as a project")


def _log_readers(service: SessionService) -> Callable[[UUID], None]:
    def consume(session_id: UUID) -> None:
        try:
            service.consume_logs(session_id)
        except Exception as exc:
            _logger.exception("Session log reader failed for %s", session_id)
            service.reading_failed(session_id, str(exc))

    def attach(session_id: UUID) -> None:
        Thread(target=consume, args=(session_id,), daemon=True).start()

    return attach


def _compose(
    *,
    flags: FeatureFlags,
    database: DatabaseFiles,
    git_binary: Path,
    runtime: SessionRuntime,
) -> tuple[FastAPI, SessionService]:
    db = Database(database.path)
    db.copy_before_update(database.backups)
    db.migrate()
    clock = runtime.clock
    node_id = _register_local_node(db, clock)
    for directory in (runtime.storage.workspaces, runtime.storage.artifacts):
        directory.mkdir(parents=True, exist_ok=True)
    projects = SqliteProjectRepository(db)
    host = SessionHost(runtime.execution, GitVcsAdapter(git_binary), clock, runtime.storage)
    limits = SqliteLimitRepository(db)
    sessions = SqliteSessionRepository(db)
    usage = SqliteTokenUsageRepository(db)
    service = SessionService(
        repositories=SessionRepositories(
            sessions=sessions,
            events=SqliteEventRepository(db),
            usage=usage,
            limits=limits,
            artifacts=SqliteArtifactRepository(db),
            projects=projects,
        ),
        host=host,
        providers=runtime.providers,
        image=runtime.image,
    )
    attach = _log_readers(service)
    snapshots = SqliteSnapshotRepository(db)
    nodes = SqliteNodeRepository(db)
    branches = BranchFetcher(
        sessions=sessions, projects=projects, host=host, environment=os.environ
    )
    runner = OrchestratorRunner(
        repositories=OrchestratorRepositories(
            runs=SqliteOrchestratorRepository(db),
            snapshots=snapshots,
            projects=projects,
            nodes=nodes,
        ),
        sessions=service,
        placement=Placement(node_id, MAX_WORKING_RUNS),
        hooks=StepHooks(
            branches.fetch_once,
            attach,
            local_checks.log_reader(host.storage.artifacts),
            local_checks.run_is_checked(db, runtime.home.resolve()),
        ),
    )
    retention = RetentionService(
        repository=SqliteRetentionRepository(db),
        branches=branches,
        host=host,
        policy=RetentionPolicy(backups=database.backups),
    )
    node = NodeWatch(runtime.execution)
    jobs = _BackgroundJobs(
        node=node,
        clock=clock,
        scheduler=LimitScheduler(service, clock, attach),
        quotas=QuotaRefresher(limits, runtime.providers),
        branches=branches,
        runner=runner,
        retention=retention,
        containers=ContainerCleanup(sessions, runtime.execution),
        checks=local_checks.build(
            db,
            local_checks.CheckWiring(
                host, service.starts, runtime.image, node_id, runtime.home.resolve()
            ),
        ).tick,
    )
    project_service = ProjectService(projects=projects, vcs=host.vcs, clock=clock)
    home = runtime.home.resolve()
    _register_home(project_service, home)
    runs = RunService(SqliteRunRepository(db), sessions, usage, node)
    starter = RunStarter(runner, projects, home)
    requests = SessionRequests(service, RequestRepositories(projects, snapshots), node_id, attach)
    catalog = CatalogService(nodes, limits)
    routers = [
        build_api_router(HealthService(version=__version__, flags=flags)),
        build_projects_router(project_service),
        build_orchestrators_router(
            OrchestratorApi(WorkflowRequests(runner, load_orchestrator_yaml), flags)
        ),
        build_sessions_router(SessionApi(service, requests, runs)),
        build_runs_router(runs, starter),
        build_limits_router(catalog),
        build_nodes_router(catalog),
    ]
    app = create_fastapi_app(
        __version__,
        routers,
        lifespan=_lifespan(service, StartupReconciler(service, runtime.execution, attach), jobs),
    )
    analytics.install(app, db)
    issues.install(app, db, clock)
    settings.install(app, db, retention)
    remote_access.install(
        app,
        remote_access.RemoteAccessWiring(clock, home_address, build_product_pages),
    )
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


def _lock_database(database_path: Path) -> None:
    database_path.parent.mkdir(parents=True, exist_ok=True)
    lock = os.open(lock_file(database_path), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as exc:
        os.close(lock)
        raise RuntimeError(f"Another Nightdokk is already using {database_path}") from exc


def _required_env(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"{name} environment variable must be set")
    return value


def _database_files_from_env() -> DatabaseFiles:
    path = Path(_required_env("NIGHTDOKK_DB_PATH")).resolve()
    backups = os.environ.get("NIGHTDOKK_BACKUP_DIR")
    return DatabaseFiles(path, Path(backups).resolve() if backups else None)


def _compose_from_env() -> tuple[FastAPI, SessionService]:
    database = _database_files_from_env()
    git_binary = shutil.which("git")
    if git_binary is None:
        raise RuntimeError("git binary not found on PATH")
    podman_binary = shutil.which("podman")
    if podman_binary is None:
        raise RuntimeError("podman binary not found on PATH")
    image = _required_env("NIGHTDOKK_SESSION_IMAGE")
    database_path = database.path
    _lock_database(database_path)

    return _compose(
        flags=load_feature_flags_from_env(),
        database=database,
        git_binary=Path(git_binary),
        runtime=SessionRuntime(
            execution=LocalPodmanNode(
                Path(podman_binary),
                uuid5(NAMESPACE_URL, database_path.as_uri()),
                limits=load_podman_limits_from_env(os.environ),
            ),
            providers={
                "claude": ClaudeProvider("claude"),
                "codex": CodexProvider("codex"),
                "antigravity": AntigravityProvider("agy"),
            },
            storage=SessionStorage(
                database_path.parent / "sessions",
                database_path.parent / "artifacts",
                max_events=10_000,
                max_stream_bytes=64 * 1024 * 1024,
            ),
            image=image,
            clock=SystemClock(),
            home=Path(__file__).resolve().parents[3],
        ),
    )


def build_app_from_env() -> FastAPI:
    app, _ = _compose_from_env()
    return app


class _DockServer(uvicorn.Server):
    def __init__(self, app: FastAPI, sessions: SessionService, address: argparse.Namespace) -> None:
        super().__init__(
            uvicorn.Config(
                app,
                host=address.host,
                port=address.port,
                timeout_graceful_shutdown=address.stop_seconds,
            )
        )
        self._sessions = sessions
        self._stop_seconds: int = address.stop_seconds

    def handle_exit(self, sig: int, frame: FrameType | None) -> None:
        self._sessions.starts.stop(self._stop_seconds)
        super().handle_exit(sig, frame)


def _doctor(options: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="nightdokk doctor")
    parser.add_argument("--backend-port", type=int, required=True)
    parser.add_argument("--frontend-port", type=int, required=True)
    parser.add_argument("--json", action="store_true")
    arguments = parser.parse_args(options)
    database = _database_files_from_env()
    setup = doctor.DoctorSetup(
        database=database.path,
        backups=database.backups,
        image=_required_env("NIGHTDOKK_SESSION_IMAGE"),
        repository=Path(__file__).parents[3],
        backend_port=arguments.backend_port,
        frontend_port=arguments.frontend_port,
        platform=sys.platform,
        session_memory_mb=load_podman_limits_from_env(os.environ).memory_mb,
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
    parser = argparse.ArgumentParser(prog="nightdokk")
    parser.add_argument("--host", required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--stop-seconds", type=int, default=int(_STOP_WAIT.total_seconds()))
    arguments = parser.parse_args()
    app, sessions = _compose_from_env()
    _DockServer(app, sessions, arguments).run()
