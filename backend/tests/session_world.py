import os
import sqlite3
from collections import Counter
from collections.abc import Callable, Generator, Iterator
from contextlib import contextmanager, suppress
from dataclasses import dataclass, replace
from datetime import timedelta
from functools import partial
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

import pytest

from demo.fakes import FakeClock, FakeConnections, FakeProvider
from nightdokk.adapters.manifests import manifest_names
from nightdokk.adapters.session_files import LocalSessionFiles
from nightdokk.adapters.sqlite.catalog import SqliteSnapshotRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.background import BackgroundLoop, Jobs
from nightdokk.app.branches import BranchFetcher
from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.log_readers import LogReaders
from nightdokk.app.node_gate import NodeGate
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.reconciler import StartupReconciler
from nightdokk.app.session_host import SessionHost, SessionStorage
from nightdokk.app.session_requests import RequestRepositories, SessionRequests
from nightdokk.app.sessions import SessionService
from nightdokk.app.waiting_actions import WaitingActions
from nightdokk.core.connection import StartRefusedError
from nightdokk.core.models import (
    NetworkBlockedPayload,
    Session,
    StateChangedPayload,
    WorktreeInfo,
    WorktreeStatus,
)
from nightdokk.core.ports import BranchAdditions, ContainerInfo, ContainerSpec, FetchedBranch
from support import session_repositories
from turns import TurnCondition, TurnLock, Turns


@dataclass(frozen=True)
class Output:
    lines: tuple[str, ...]
    exit_code: int = 0


STOPPED = 137
FINISHED = Output(("id\n", "done\n"))
NOTHING = Output(())


class TurnPodman:
    def __init__(self, turns: Turns) -> None:
        self._turns = turns
        self.next_outputs: list[Output] = []
        self._created = 0
        self._outputs: dict[str, Output] = {}
        self._printed: Counter[str] = Counter()
        self._containers: dict[str, ContainerInfo] = {}
        self.answers_left: int | None = None

    def _is_gone(self) -> bool:
        if self.answers_left is None:
            return False
        self.answers_left -= 1
        return self.answers_left < 0

    def _call(self, name: str) -> None:
        self._turns.pause(name)
        if self._is_gone():
            raise RuntimeError("Cannot connect to Podman")
        if self._turns.fails(name):
            raise RuntimeError(f"podman {name} failed")

    def is_available(self) -> bool:
        self._turns.pause("ask podman")
        if self._is_gone():
            return False
        return not self._turns.fails("ask podman")

    def has_image(self, image: str) -> bool | None:
        return None if self._is_gone() else True

    def workspace_problem(self, provider: str, workspace: Path) -> str | None:
        return None

    def start_container(self, spec: ContainerSpec) -> str:
        self._call("create")
        self._created += 1
        identifier = str(self._created)
        created = ContainerInfo(
            identifier, spec.session_id, spec.node_id, False, 0, network_open=True, started=False
        )
        self._containers[identifier] = created
        if not spec.may_start():
            self.discard_container(identifier)
            raise StartRefusedError
        try:
            self._call("start")
            self._outputs[identifier] = self.next_outputs.pop(0) if self.next_outputs else FINISHED
            self._containers[identifier] = replace(
                created, running=True, exit_code=None, started=True
            )
            self._call("report the start")
        except RuntimeError:
            with suppress(RuntimeError):
                self.discard_container(identifier)
            raise
        return identifier

    def discard_container(self, container_id: str) -> None:
        self._call("discard")
        self._containers.pop(container_id, None)

    def _exit(self, container_id: str, code: int) -> None:
        found = self._containers.get(container_id)
        if found is not None and found.running:
            self._containers[container_id] = replace(found, running=False, exit_code=code)

    def stop_container(self, container_id: str) -> None:
        self._call("stop")
        self._exit(container_id, STOPPED)

    def remove_container(self, container_id: str) -> None:
        self._call("remove")
        if container_id in self.running():
            raise RuntimeError("podman does not remove a running container")
        self._containers.pop(container_id, None)

    def release_network(self, container_id: str) -> NetworkBlockedPayload | None:
        self._call("release")
        if (found := self._containers.get(container_id)) is not None:
            self._containers[container_id] = replace(found, network_open=False)
        return None

    def remove_abandoned_networks(self) -> None:
        self._call("networks")

    def inspect_container(self, container_id: str) -> ContainerInfo:
        self._call("inspect")
        if container_id not in self._containers:
            raise RuntimeError("no such container")
        return self._containers[container_id]

    def list_managed_containers(self) -> list[ContainerInfo]:
        self._call("list")
        return list(self._containers.values())

    def _read_log(self, container_id: str) -> Iterator[str]:
        try:
            self._call("read log")
            if container_id not in self._containers:
                raise RuntimeError("no such container")
        except RuntimeError as exc:
            yield f"Error: {exc}\n"
            raise

    def stream_logs(self, container_id: str) -> Iterator[str]:
        output = self._outputs.get(container_id, NOTHING)
        for number, line in enumerate(output.lines, 1):
            yield from self._read_log(container_id)
            if number > self._printed[container_id]:
                if container_id not in self.running():
                    return
                self._printed[container_id] = number
            yield line
        yield from self._read_log(container_id)
        self._exit(container_id, output.exit_code)

    def read_ended_log(self, container_id: str, max_bytes: int) -> Iterator[str]:
        yield from list(self.stream_logs(container_id))

    def check_disk_space_bytes(self, path: Path) -> int:
        self._call(f"disk of {path.name}")
        return 10**10

    def finish(self, container_id: str) -> None:
        output = self._outputs[container_id]
        self._printed[container_id] = len(output.lines)
        self._exit(container_id, output.exit_code)

    def running(self) -> list[str]:
        return [found.id for found in self._containers.values() if found.running]

    def printed(self) -> list[str]:
        return [
            line
            for container_id, output in self._outputs.items()
            for line in output.lines[: self._printed[container_id]]
        ]

    def launched(self) -> int:
        return len(self._outputs)

    def kept(self) -> list[str]:
        return list(self._containers)


class TurnVcs:
    def __init__(self, turns: Turns) -> None:
        self._turns = turns

    def _call(self, name: str) -> None:
        self._turns.pause(name)
        if self._turns.fails(name):
            raise RuntimeError(f"git {name} failed")

    def list_worktrees(self, repo_path: Path, worktrees_root: Path | None) -> list[WorktreeInfo]:
        return [WorktreeInfo(path=repo_path, branch="main", head_sha="1" * 40)]

    def worktree_statuses(
        self, repo_path: Path, worktrees_root: Path | None
    ) -> list[WorktreeStatus]:
        raise NotImplementedError

    def create_isolated_clone(self, source_path: Path, branch_name: str, target_dir: Path) -> None:
        self._call("clone")
        target_dir.mkdir()

    def fetch_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str, checked: str | None = None
    ) -> FetchedBranch:
        self._call("fetch")
        return FetchedBranch(changed=True, head="1" * 40)

    def added_by_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str
    ) -> BranchAdditions:
        raise NotImplementedError

    def has_uncommitted_changes(self, clone: Path) -> bool:
        raise NotImplementedError

    def clone_commit(self, source_path: Path, commit: str, target_dir: Path) -> None:
        raise NotImplementedError

    def remove_workspace(self, workspace_dir: Path) -> None:
        raise NotImplementedError

    def remote_url(self, repo_path: Path) -> str | None:
        return None

    def manifest_names(self, repo_path: Path) -> frozenset[str]:
        return manifest_names(repo_path)

    def is_folder(self, path: Path) -> bool:
        return path.is_dir()

    def can_read_folder(self, path: Path) -> bool:
        return os.access(path, os.R_OK | os.X_OK)

    def has_workspace(self, workspace: Path) -> bool:
        return workspace.exists()


class TurnSessions(SqliteSessionRepository):
    def __init__(self, database: Database, turns: Turns) -> None:
        super().__init__(database)
        self._turns = turns

    def _call(self, name: str) -> None:
        if self._turns.fails(name):
            raise sqlite3.OperationalError("database is locked")

    @contextmanager
    def stream_transaction(self) -> Generator[None]:
        self._turns.pause("write")
        with self._turns.pinned():
            self._call("write")
            with super().stream_transaction(), self._database.connect() as writer:
                before = writer.total_changes
                yield
                if writer.total_changes > before:
                    self._call("commit")

    def get_session(self, session_id: UUID) -> Session:
        self._turns.pause("read")
        return super().get_session(session_id)

    def update_session(self, session: Session) -> None:
        self._call("save")
        super().update_session(session)


class World:
    def __init__(self, folder: Path, turns: Turns, patch: pytest.MonkeyPatch) -> None:
        self._folder = folder
        self._turns = turns
        self._patch = patch
        self._database = Database(folder / "world.db")
        self._watching = sqlite3.connect(folder / "world.db")
        template = session_repositories(self._database).sessions.list_sessions()[0]
        identifier = uuid4()
        self.session = template.validated_copy(id=identifier, branch_name=f"nightdokk/{identifier}")
        for name in ("workspaces", "artifacts"):
            (folder / name).mkdir()
        self.clock, self.podman = FakeClock(), TurnPodman(turns)
        self.connections = FakeConnections()
        self.racing = False
        self.start_nightdokk()
        self.gate.recover(lambda: None)

    def start_nightdokk(self) -> None:
        self._patch.setattr(
            "nightdokk.app.session_turns.Condition", lambda: TurnCondition(self._turns)
        )
        self._patch.setattr("nightdokk.app.sessions.Lock", lambda: TurnLock(self._turns))
        self._readers: list[Callable[[], None]] = []
        self.sessions = TurnSessions(self._database, self._turns)
        repositories = replace(session_repositories(self._database), sessions=self.sessions)
        storage = SessionStorage(self._folder / "workspaces", self._folder / "artifacts", 30, 64)
        self.gate = NodeGate(self.podman)
        host = SessionHost(
            self.gate,
            TurnVcs(self._turns),
            LocalSessionFiles(storage.workspaces, storage.artifacts),
            self.clock,
            storage,
            self._start_reader,
            self.connections,
        )
        self.service = SessionService(
            repositories=repositories,
            host=host,
            providers={"codex": FakeProvider()},
            image="test-image",
        )
        catalog = RequestRepositories(
            repositories.projects, SqliteSnapshotRepository(self._database)
        )
        self.requests = SessionRequests(self.service, catalog, self.session.node_id, self.gate)
        self.service.readers = LogReaders(self.service, self._start_reader, self._turns.sleep)
        self.service.waiting_actions = WaitingActions(
            self.service.executor, self.service.starts, self._start_cancel
        )
        reconciler = StartupReconciler(self.service, self.gate)
        self.scheduler = LimitScheduler(self.service, self.clock)
        cleanup: ContainerCleanup = reconciler.cleanup
        branches = BranchFetcher(repositories=repositories, host=host, environment={})
        self.recover = partial(self.gate.recover, reconciler.reconcile)
        self._background = BackgroundLoop(
            self.clock,
            Jobs(
                recover=self.recover,
                scheduler=self.scheduler,
                node=NodeWatch(self.gate),
                keep_database=lambda: None,
                fetch_branches=branches.tick,
                advance_workflows=lambda: None,
                run_checks=lambda: None,
                remove_containers=cleanup.remove_finished,
                stop_containers=cleanup.stop_unneeded,
                carry_out_actions=self.service.waiting_actions.carry_out_waiting,
            ),
        )

    def restart_nightdokk(self) -> None:
        self.start_nightdokk()
        self.work_in_background()

    def _start_reader(self, job: Callable[[], None]) -> None:
        if self.racing:
            if self._turns.fails("start a reader"):
                raise RuntimeError("no thread for the reader")
            self._turns.add("reader", job)
        else:
            self._readers.append(job)

    def _start_cancel(self, job: Callable[[], None]) -> None:
        if self.racing:
            self._turns.add("carry out the cancel", job, next_up=True)
        else:
            self._readers.append(job)

    def has_reader_jobs(self) -> bool:
        return bool(self._readers)

    def read_logs(self) -> None:
        while self._readers:
            self._readers.pop(0)()

    def work_in_background(self) -> None:
        self._background.run_due()

    def pass_time(self, time: timedelta) -> None:
        self.clock.offset += time

    def state(self) -> str | None:
        query = "SELECT state FROM sessions WHERE id = ?"
        row = self._watching.execute(query, (str(self.session.id),)).fetchone()
        return None if row is None else str(row[0])

    def saved(self, kind: Literal["cancel", "archive"]) -> tuple[str, ...]:
        query = "SELECT state FROM session_actions WHERE session_id = ? AND kind = ?"
        rows = self._watching.execute(query, (str(self.session.id), kind)).fetchall()
        return tuple(str(row[0]) for row in rows)

    def is_archived(self) -> bool:
        query = "SELECT archived_at FROM sessions WHERE id = ?"
        row = self._watching.execute(query, (str(self.session.id),)).fetchone()
        return row is not None and row[0] is not None

    def endings_that_wait(self) -> int:
        query = (
            "SELECT COUNT(*) FROM session_actions"
            " WHERE session_id = ? AND ending_json IS NOT NULL AND state = 'waiting'"
        )
        return int(self._watching.execute(query, (str(self.session.id),)).fetchone()[0])

    def questions(self) -> int:
        events = self.service.events_after(self.session.id, 0)
        return sum(event.kind == "input_requested" for event in events)

    def paused_for_a_limit(self) -> bool:
        events = self.service.events_after(self.session.id, 0)
        paused = any(
            StateChangedPayload.model_validate_json(event.payload_json).state == "paused_limit"
            for event in events
            if event.kind == "state_changed"
        )
        limits = session_repositories(self._database).limits.list_limits()
        return paused and any(limit.source == "rate_limit_signal" for limit in limits)

    def close(self) -> None:
        self._watching.close()
        self._database.close()
