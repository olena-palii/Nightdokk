import subprocess
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from demo.fakes import NOW, FakeClock, FakeConnections, FakeExecutionNode
from nightdokk.adapters.session_files import LocalSessionFiles
from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository, SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.orchestrators import SqliteOrchestratorRepository
from nightdokk.adapters.sqlite.retention import SqliteRetentionRepository
from nightdokk.adapters.sqlite.sessions import (
    SqliteActionRepository,
    SqliteEventRepository,
    SqliteSessionRepository,
)
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.retention import RetentionPolicy, RetentionService
from nightdokk.app.session_host import SessionHost, SessionStorage
from nightdokk.app.session_states import SessionStates
from nightdokk.core.models import (
    BranchFetchDone,
    BranchFetchRefused,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    Session,
)
from nightdokk.core.ports import TokenCounts, UsageRecord
from nightdokk.core.state_machine import SessionState, transition
from nightdokk.features.analytics.sqlite import SqliteAnalyticsRepository
from support import GIT, Jobs, session_like, session_repositories


def _host(clock: FakeClock, workspaces: Path, artifacts: Path) -> SessionHost:
    return SessionHost(
        execution=FakeExecutionNode(),
        vcs=GitVcsAdapter(Path(GIT)),
        files=LocalSessionFiles(workspaces, artifacts),
        clock=clock,
        storage=SessionStorage(workspaces, artifacts, 100, 4096),
        spawn=Jobs(),
        connections=FakeConnections(),
    )


def _branches(db: Database, host: SessionHost) -> BranchFetcher:
    return BranchFetcher(
        repositories=session_repositories(db),
        host=host,
        environment={},
    )


def test_prunes_expired_storage_and_preserves_analytics(
    stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    db, initial = stored_session
    SqliteRetentionRepository(db).set_auto_backup(False)
    sessions = SqliteSessionRepository(db)
    events = SqliteEventRepository(db)
    usage = SqliteTokenUsageRepository(db)
    vcs = GitVcsAdapter(Path(GIT))
    repo = SqliteProjectRepository(db).get_project(initial.project_id).repo_path
    subprocess.run([GIT, "init", "-b", "main"], cwd=repo, check=True, capture_output=True)
    subprocess.run(
        [
            GIT,
            "-c",
            "user.name=Test",
            "-c",
            "user.email=t@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "initial",
        ],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    workspaces, artifacts, backups = (
        tmp_path / name for name in ("sessions", "artifacts", "backups")
    )
    running = transition(transition(initial.state, SessionState.PROVISIONING), SessionState.RUNNING)
    terminal = transition(running, SessionState.COMPLETED)
    for age, pinned in [(31, False), (31, True), (7, False)]:
        identifier = uuid4()
        finished_at = NOW - timedelta(days=age)
        session = session_like(
            initial,
            id=identifier,
            branch_name=f"nightdokk/{identifier}",
            state=terminal,
            pinned=pinned,
            started_at=finished_at - timedelta(seconds=1),
            finished_at=finished_at,
            archived_at=finished_at,
        )
        sessions.create_session(session, ("retention-test",))
        workspace = workspaces / str(identifier) / "workspace"
        vcs.create_isolated_clone(repo, session.branch_name, workspace)
        artifact = artifacts / str(identifier) / "PLAN.md"
        artifact.parent.mkdir(parents=True)
        artifact.write_text("plan")

    events.append_event(initial.id, "tool_call", "{}", NOW - timedelta(days=91))
    boundary = events.append_event(initial.id, "tool_call", "{}", NOW - timedelta(days=90))
    usage.record_usage(UsageRecord(initial.id, "codex", "default", "x", TokenCounts(10, 4), NOW))

    retention = RetentionService(
        repository=SqliteRetentionRepository(db),
        branches=_branches(db, _host(FakeClock(), workspaces, artifacts)),
        host=_host(FakeClock(), workspaces, artifacts),
        policy=RetentionPolicy(backups=backups),
    )
    retention.run()
    retention.run()

    assert events.list_events(initial.id) == [boundary]
    tagged = sessions.list_sessions(tag="retention-test")
    assert len(tagged) == 3
    for session in tagged:
        recent = session.finished_at == NOW - timedelta(days=7)
        assert (workspaces / str(session.id) / "workspace").exists() == recent
        assert (artifacts / str(session.id) / "PLAN.md").exists() == (recent or session.pinned)
    assert sum(session.pinned for session in tagged) == 1
    assert usage.usage_by_model(initial.id) == {"x": TokenCounts(10, 4)}
    assert SqliteAnalyticsRepository(db).list_tags() == ["before", "retention-test"]
    assert SqliteSnapshotRepository(db).get_snapshot(initial.snapshot_id).id == initial.snapshot_id
    assert sessions.get_session(initial.id).id == initial.id
    assert not backups.exists()


@dataclass(frozen=True)
class SharedRun:
    db: Database
    steps: tuple[UUID, UUID]
    clock: FakeClock
    storage: SessionStorage
    workspace: Path
    retention: RetentionService

    def left_after(self, days: float) -> tuple[bool, bool, bool]:
        self.clock.offset = timedelta(days=days)
        self.retention.run()
        saved = [(self.storage.artifacts / str(one)).exists() for one in self.steps]
        return self.workspace.exists(), saved[0], saved[1]


type ArchivedDaysAgo = tuple[int | None, int | None]


def _shared_run(
    stored_session: tuple[Database, Session], folder: Path, archived: ArchivedDaysAgo
) -> SharedRun:
    db, initial = stored_session
    repo = SqliteProjectRepository(db).get_project(initial.project_id).repo_path
    git = [GIT, "-c", "user.name=Test", "-c", "user.email=t@example.com"]
    for arguments in (["init", "-b", "main"], ["commit", "--allow-empty", "-m", "initial"]):
        subprocess.run([*git, *arguments], cwd=repo, check=True, capture_output=True)
    run = OrchestratorRun(
        id=uuid4(),
        project_id=initial.project_id,
        node_id=initial.node_id,
        snapshot_id=initial.snapshot_id,
        name="build",
        current_step_id=None,
        state=OrchestratorRunState.COMPLETED,
        created_at=NOW,
        updated_at=NOW,
    )
    SqliteOrchestratorRepository(db).create_run(run)
    clock = FakeClock()
    host = _host(clock, folder / "sessions", folder / "artifacts")
    steps = (uuid4(), uuid4())
    for step, name, age in zip(steps, ("implement", "verify"), archived, strict=True):
        SqliteSessionRepository(db).create_session(
            session_like(
                initial,
                id=step,
                orchestrator=OrchestratorLink(run_id=run.id, step_id=name),
                branch_name=f"nightdokk/{run.id}",
                state=SessionState.COMPLETED,
                created_at=NOW - timedelta(days=50 if name == "implement" else 49),
                finished_at=NOW - timedelta(days=40),
                archived_at=None if age is None else NOW - timedelta(days=age),
            )
        )
        (host.storage.artifacts / str(step)).mkdir(parents=True)
    workspace = host.storage.workspaces / str(run.id) / "workspace"
    GitVcsAdapter(Path(GIT)).create_isolated_clone(repo, f"nightdokk/{run.id}", workspace)
    retention = RetentionService(
        repository=SqliteRetentionRepository(db),
        branches=_branches(db, host),
        host=host,
        policy=RetentionPolicy(backups=folder / "backups"),
    )
    return SharedRun(db, steps, clock, host.storage, workspace, retention)


@pytest.mark.parametrize("archived", [(35, 1), (1, 35)], ids=["last", "earlier"])
def test_a_run_keeps_its_copy_until_the_session_archived_latest_expires(
    stored_session: tuple[Database, Session], tmp_path: Path, archived: ArchivedDaysAgo
) -> None:
    run = _shared_run(stored_session, tmp_path, archived)
    kept = (archived[0] == 1, archived[1] == 1)

    assert run.left_after(0) == (True, *kept)
    assert run.left_after(6) == (True, *kept)
    assert run.left_after(6.01) == (False, *kept)
    assert run.left_after(29) == (False, *kept)
    assert run.left_after(29.01) == (False, False, False)


def test_a_run_keeps_its_copy_while_the_commits_of_its_last_session_are_not_fetched(
    stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    run = _shared_run(stored_session, tmp_path, (35, 35))
    sessions = SqliteSessionRepository(run.db)
    fetched = BranchFetchDone(kind="fetched", at=NOW, head="a" * 40)
    first = sessions.get_session(run.steps[0])
    sessions.update_session(first.validated_copy(branch_fetch=fetched))
    repo = SqliteProjectRepository(run.db).get_project(first.project_id).repo_path
    git_directory, hidden = repo / ".git", repo / "unavailable"
    git_directory.rename(hidden)

    assert run.left_after(0)[0]

    hidden.rename(git_directory)
    assert not run.left_after(0)[0]


def test_an_archive_that_waits_keeps_the_copy_of_the_run_and_its_own_files(
    stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    run = _shared_run(stored_session, tmp_path, (None, 35))
    SqliteActionRepository(run.db).save_closing(run.steps[0], "archive", NOW)
    sessions = SqliteSessionRepository(run.db)
    waiting = sessions.get_session(run.steps[0])
    assert waiting.archiving

    assert run.left_after(100) == (True, True, False)

    closed = SessionStates(session_repositories(run.db), run.clock).close(waiting)
    assert closed.archived_at == run.clock.now()
    assert run.left_after(107) == (True, True, False)
    assert run.left_after(107.01) == (False, True, False)
    assert run.left_after(130.01) == (False, False, False)


def test_a_link_in_place_of_the_files_of_a_session_is_left_alone(
    stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    run = _shared_run(stored_session, tmp_path, (35, 35))
    linked, removed = (run.storage.artifacts / str(step) for step in run.steps)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "kept.txt").write_text("kept")
    linked.rmdir()
    linked.symlink_to(elsewhere)

    run.retention.run()

    assert linked.is_symlink()
    assert (elsewhere / "kept.txt").read_text() == "kept"
    assert not removed.exists()


def test_rotates_online_backups_by_day_and_iso_week(
    stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    db, initial = stored_session
    clock = FakeClock()
    backups = tmp_path / "backups"
    SqliteRetentionRepository(db).set_auto_backup(True)
    retention = RetentionService(
        repository=SqliteRetentionRepository(db),
        branches=_branches(db, _host(FakeClock(), tmp_path / "sessions", tmp_path / "artifacts")),
        host=_host(clock, tmp_path / "sessions", tmp_path / "artifacts"),
        policy=RetentionPolicy(backups=backups),
    )
    for days in range(35):
        clock.offset = timedelta(days=days)
        retention.run()
    retention.run()

    daily = sorted(backups.glob("daily-*.db"))
    weekly = sorted(backups.glob("weekly-*.db"))
    assert [path.stem for path in daily] == [
        f"daily-{(NOW + timedelta(days=day)).date()}" for day in range(28, 35)
    ]
    assert [path.stem for path in weekly] == [
        "weekly-2026-W52",
        "weekly-2026-W53",
        "weekly-2027-W01",
        "weekly-2027-W02",
    ]
    for path in (daily[-1], weekly[0]):
        copy = Database(path)
        with copy.connect() as conn:
            assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert SqliteSessionRepository(copy).get_session(initial.id) == initial


@settings(deadline=None, suppress_health_check=[HealthCheck.function_scoped_fixture])
@given(st.integers(min_value=-1000, max_value=1000))
def test_event_pruning_uses_strict_age_boundary(
    stored_session: tuple[Database, Session], seconds: int
) -> None:
    db, initial = stored_session
    events = SqliteEventRepository(db)
    repository = SqliteRetentionRepository(db)
    cutoff = NOW - timedelta(days=90)
    event = events.append_event(initial.id, "tool_call", "{}", cutoff + timedelta(seconds=seconds))
    repository.prune_events_before(cutoff)
    remaining_ids = {row.id for row in events.list_events(initial.id)}
    assert (event.id in remaining_ids) == (seconds >= 0)


def test_a_refused_fetch_is_tried_again_so_a_clone_with_fixed_commits_is_pruned(
    stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    db, initial = stored_session
    repo = SqliteProjectRepository(db).get_project(initial.project_id).repo_path
    git = [GIT, "-c", "user.name=Test", "-c", "user.email=t@example.com"]
    for arguments in (["init", "-b", "main"], ["commit", "--allow-empty", "-m", "initial"]):
        subprocess.run([*git, *arguments], cwd=repo, check=True, capture_output=True)
    identifier = uuid4()
    branch = f"nightdokk/{identifier}"
    session = session_like(
        initial,
        id=identifier,
        branch_name=branch,
        state=SessionState.COMPLETED,
        created_at=NOW - timedelta(days=30),
        finished_at=NOW - timedelta(days=30),
        archived_at=NOW - timedelta(days=30),
        branch_fetch=BranchFetchRefused(at=NOW, report="not listed any more"),
    )
    SqliteSessionRepository(db).create_session(session)
    clock = FakeClock()
    host = _host(clock, tmp_path / "sessions", tmp_path / "artifacts")
    workspace = host.storage.workspace(session)
    GitVcsAdapter(Path(GIT)).create_isolated_clone(repo, branch, workspace)
    subprocess.run(
        [*git, "commit", "--allow-empty", "-m", "fixed"],
        cwd=workspace,
        check=True,
        capture_output=True,
    )
    retention = RetentionService(
        repository=SqliteRetentionRepository(db),
        branches=_branches(db, host),
        host=host,
        policy=RetentionPolicy(backups=tmp_path / "backups"),
    )

    retention.run()

    assert not workspace.exists()
    refreshed = SqliteSessionRepository(db).get_session(session.id).branch_fetch
    assert refreshed is not None and refreshed.kind == "fetched"
