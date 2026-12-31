import hashlib
import logging
import os
import shutil
import stat
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from threading import RLock
from uuid import UUID, uuid4

from nightdokk.app.node_watch import require_node
from nightdokk.app.run_profiles import ProfileUnreadableError, read_profile
from nightdokk.app.sessions import SessionService
from nightdokk.app.stopping import StoppingError
from nightdokk.app.workspaces import CloneSource, SharedWorkspace
from nightdokk.core.approvals import require_moved, require_open_approval
from nightdokk.core.models import (
    BranchFetch,
    BranchFetchFailed,
    BranchFetchFailedReason,
    BranchFetchOffBranch,
    BranchFetchRefused,
    ConfigSnapshot,
    LaunchFailedReason,
    Node,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    ProfileUnreadableReason,
    RetriesExhaustedReason,
    RoundsCause,
    RoundsExhaustedReason,
    Session,
    StepFailedReason,
    WorkflowFailure,
)
from nightdokk.core.orchestrator import DONE, OrchestratorSpec, OrchestratorStep
from nightdokk.core.ports import (
    NodeRepositoryPort,
    OrchestratorRepositoryPort,
    ProjectRepositoryPort,
    SnapshotRepositoryPort,
)
from nightdokk.core.run_capacity import free_places
from nightdokk.core.run_stages import (
    MAX_WORK_ROUNDS,
    WorkOutcome,
    off_branch_prompt,
    refused_prompt,
    rework_prompt,
    transition_run,
    work_outcome,
)
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

_logger = logging.getLogger(__name__)
_OVER = (OrchestratorRunState.COMPLETED, OrchestratorRunState.CANCELLED)
_START_ERRORS = (LookupError, ValueError, OSError, RuntimeError)
_STREAM_FILES = {"stream.jsonl", "stream.jsonl.gz", "stream.jsonl.gz.tmp", "stream.pending"}


def _copy_artifacts(source: Path, destination: Path) -> None:
    fd = os.open(source, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        _copy_artifact_entries(fd, destination)
    finally:
        os.close(fd)


def _copy_artifact_entries(directory: int, destination: Path) -> None:
    for name in os.listdir(directory):
        if name in _STREAM_FILES:
            continue
        metadata = os.stat(name, dir_fd=directory, follow_symlinks=False)
        target = destination / name
        if stat.S_ISDIR(metadata.st_mode):
            child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
            try:
                target.mkdir()
                _copy_artifact_entries(child, target)
            finally:
                os.close(child)
        elif stat.S_ISREG(metadata.st_mode):
            _copy_artifact_file(directory, name, target)


def _copy_artifact_file(directory: int, name: str, target: Path) -> None:
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, "rb") as source:
        if stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            with target.open("xb") as output:
                shutil.copyfileobj(source, output)


@dataclass(frozen=True)
class OrchestratorRepositories:
    runs: OrchestratorRepositoryPort
    snapshots: SnapshotRepositoryPort
    projects: ProjectRepositoryPort
    nodes: NodeRepositoryPort


@dataclass(frozen=True)
class StepHooks:
    fetch_branch: Callable[[UUID], BranchFetch | None]
    check_log: Callable[[UUID, str], str | None]
    is_checked: Callable[[UUID], bool]


@dataclass(frozen=True)
class Placement:
    node_id: UUID
    capacity: int


@dataclass(frozen=True)
class _StepStart:
    step: OrchestratorStep
    source_ref: str
    source: CloneSource | SharedWorkspace | None


def _retries_exhausted(
    spec: OrchestratorSpec, step: OrchestratorStep, run: OrchestratorRun, attempts: list[Session]
) -> bool:
    retries = spec.retry_limit(step)
    link = OrchestratorLink(run_id=run.id, step_id=step.id)
    return bool(retries) and sum(attempt.orchestrator == link for attempt in attempts) > retries


class OrchestratorRunner:
    def __init__(
        self,
        *,
        repositories: OrchestratorRepositories,
        sessions: SessionService,
        placement: Placement,
        hooks: StepHooks,
    ) -> None:
        self._runs = repositories.runs
        self._snapshots = repositories.snapshots
        self._projects = repositories.projects
        self._nodes = repositories.nodes
        self._sessions = sessions
        self._execution = sessions.host.execution
        self._clock = sessions.host.clock
        self._node_id = placement.node_id
        self._hooks = hooks
        self._capacity = placement.capacity
        self._lock = RLock()

    def start(
        self,
        spec: OrchestratorSpec,
        project_id: UUID,
        source_ref: str | None,
        tags: tuple[str, ...] = (),
    ) -> OrchestratorRun:
        self._projects.get_project(project_id)
        require_node(self._execution)
        node = next(node for node in self._nodes.list_nodes() if node.id == self._node_id)
        self._require_capabilities(spec, node)
        payload = spec.model_dump_json()
        now = self._clock.now()
        snapshot = self._snapshots.save_or_get_snapshot(
            ConfigSnapshot(
                id=uuid4(),
                kind="orchestrator",
                payload_json=payload,
                sha256=hashlib.sha256(payload.encode()).hexdigest(),
                created_at=now,
            )
        )
        run = OrchestratorRun(
            id=uuid4(),
            project_id=project_id,
            node_id=node.id,
            snapshot_id=snapshot.id,
            name=spec.name,
            current_step_id=spec.steps[0].id,
            state=OrchestratorRunState.QUEUED,
            source_ref=source_ref,
            created_at=now,
            updated_at=now,
        )
        with self._lock, self._sessions.starts.starting():
            line_is_empty = not self._runs.list_queued_runs()
            self._runs.create_run(run, tags)
            if not (line_is_empty and self._free_places() > 0):
                return run
            try:
                return self._launch(run, spec, self._first_start(run, spec))
            except _START_ERRORS as exc:
                self._fail_unstarted(run, exc)
                raise

    def _free_places(self) -> int:
        loads = (
            (run.state, self._latest_step_state(run)) for run in self._runs.list_running_runs()
        )
        return free_places(self._capacity, loads)

    def _latest_step_state(self, run: OrchestratorRun) -> SessionState | None:
        attempts = self._runs.step_sessions(run.id)
        return attempts[-1].state if attempts else None

    def _first_start(self, run: OrchestratorRun, spec: OrchestratorSpec) -> _StepStart:
        project = self._projects.get_project(run.project_id)
        return _StepStart(
            spec.steps[0],
            run.source_ref or str(project.repo_path),
            CloneSource(project.repo_path) if run.source_ref is None else None,
        )

    def _fail_unstarted(self, run: OrchestratorRun, exc: Exception) -> None:
        if self._runs.get_run(run.id).state != run.state:
            return
        step_id = run.current_step_id or "unknown"
        self._state(
            run,
            OrchestratorRunState.FAILED,
            step_id,
            LaunchFailedReason(step_id=step_id, error=str(exc)),
        )

    def _reconcile_started(self) -> None:
        for run in self._runs.list_queued_runs():
            if self._runs.step_sessions(run.id):
                self._state(run, OrchestratorRunState.RUNNING, run.current_step_id)

    def _start_queued(self) -> None:
        queued, free = self._runs.list_queued_runs(), self._free_places()
        for run in queued:
            if free <= 0 or not self._execution.is_available():
                return
            try:
                self._launch_first(run)
            except _START_ERRORS as exc:
                self._fail_unstarted(run, exc)
                continue
            free -= 1

    def _launch_first(self, run: OrchestratorRun) -> OrchestratorRun:
        spec = read_profile(self._snapshots, run.snapshot_id)
        return self._launch(run, spec, self._first_start(run, spec))

    def _start_lost_step(self, run: OrchestratorRun) -> OrchestratorRun:
        if not self._execution.is_available():
            return run
        try:
            return self._launch_first(run)
        except _START_ERRORS as exc:
            self._fail_unstarted(run, exc)
            return self._runs.get_run(run.id)

    @staticmethod
    def _require_capabilities(spec: OrchestratorSpec, node: Node) -> None:
        if any(step.needs_graphics for step in spec.steps) and not (
            "xvfb" in node.capabilities or "gpu" in node.capabilities
        ):
            raise ValueError(f"Node {node.name!r} requires xvfb or gpu capability")

    def get_run(self, run_id: UUID) -> OrchestratorRun:
        return self._runs.get_run(run_id)

    def _state(
        self,
        run: OrchestratorRun,
        state: OrchestratorRunState,
        step_id: str | None,
        failure: WorkflowFailure | None = None,
    ) -> OrchestratorRun:
        updated = run.validated_copy(
            state=transition_run(run.state, state),
            current_step_id=step_id,
            failure=failure,
            updated_at=self._clock.now(),
        )
        if state in _OVER:
            steps = [step.id for step in self._runs.step_sessions(run.id)]
            self._sessions.archive_steps(steps, partial(self._runs.update_run, updated))
        else:
            self._runs.update_run(updated)
        return updated

    def _launch(
        self, run: OrchestratorRun, spec: OrchestratorSpec, start: _StepStart
    ) -> OrchestratorRun:
        step = start.step
        provider = step.provider or spec.defaults.provider
        mode = step.mode or spec.defaults.mode
        if provider is None or mode is None:
            raise ValueError("Validated orchestrator step requires a provider and mode")
        identifier = uuid4()
        now = self._clock.now()
        session = Session(
            id=identifier,
            node_id=run.node_id,
            project_id=run.project_id,
            snapshot_id=run.snapshot_id,
            orchestrator=OrchestratorLink(run_id=run.id, step_id=step.id),
            title=f"{run.name}: {step.id}",
            provider=provider,
            agent=step.agent,
            mode=mode,
            source_ref=start.source_ref,
            branch_name=f"nightdokk/{run.id}",
            state=SessionState.QUEUED,
            needs_graphics=step.needs_graphics,
            created_at=now,
            updated_at=now,
        )
        with self._sessions.starts.starting():
            run = self._state(run, OrchestratorRunState.RUNNING, step.id)
            try:
                self._sessions.start(session, step.prompt, source=start.source)
            except (LookupError, ValueError, OSError, RuntimeError) as exc:
                failure = LaunchFailedReason(step_id=step.id, error=str(exc))
                self._state(run, OrchestratorRunState.FAILED, step.id, failure)
                raise
        return run

    def tick(self) -> None:
        with self._lock:
            self._reconcile_started()
            for run in self._runs.list_running_runs():
                try:
                    self._move_on(run)
                except StoppingError:
                    raise
                except Exception:
                    _logger.exception("Workflow run %s could not move on", run.id)
            self._start_queued()

    def approve(self, run_id: UUID, session_id: UUID) -> OrchestratorRun:
        with self._lock, self._sessions.starts.starting():
            run = self._runs.get_run(run_id)
            require_open_approval(run, self._runs.step_sessions(run_id), session_id)
            require_node(self._execution)
            moved = self._move_on(run, approved=True)
            require_moved(moved)
            return moved

    def cancel(self, run_id: UUID) -> OrchestratorRun:
        with self._lock:
            run = self._runs.get_run(run_id)
            if run.state == OrchestratorRunState.CANCELLED:
                return run
            if run.state != OrchestratorRunState.FAILED:
                raise ValueError(f"Only a failed run can be cancelled, and this one is {run.state}")
            return self._state(run, OrchestratorRunState.CANCELLED, None, run.failure)

    def _move_on(self, run: OrchestratorRun, *, approved: bool = False) -> OrchestratorRun:
        try:
            return self._advance(run, approved=approved)
        except ProfileUnreadableError as exc:
            failure = ProfileUnreadableReason(error=exc.error)
            return self._state(run, OrchestratorRunState.FAILED, run.current_step_id, failure)

    def _held(
        self, run: OrchestratorRun, previous: Session, step_id: str
    ) -> OrchestratorRun | None:
        if previous.state == SessionState.PAUSED_LIMIT:
            if run.state == OrchestratorRunState.PAUSED_LIMIT:
                return run
            return self._state(run, OrchestratorRunState.PAUSED_LIMIT, step_id)
        if previous.state not in TERMINAL_STATES:
            if run.state == OrchestratorRunState.PAUSED_LIMIT:
                return self._state(run, OrchestratorRunState.RUNNING, step_id)
            return run
        if previous.branch_fetch is None and self._may_still_run(previous.id):
            return run
        if previous.state == SessionState.CANCELLED:
            return self._state(run, OrchestratorRunState.CANCELLED, None)
        return self._after_fetch(run, previous, step_id)

    def _may_still_run(self, session_id: UUID) -> bool:
        try:
            containers = self._sessions.containers.of_session(session_id)
            return any(container.running for container in containers)
        except (OSError, RuntimeError):
            if self._execution.is_available():
                raise
            return True

    def _after_fetch(
        self, run: OrchestratorRun, previous: Session, step_id: str
    ) -> OrchestratorRun | None:
        fetch = self._hooks.fetch_branch(previous.id)
        if fetch is None:
            return run
        handed_over = previous.state == SessionState.COMPLETED
        if isinstance(fetch, BranchFetchFailed):
            failure = BranchFetchFailedReason(step_id=step_id, error=fetch.error)
            return self._state(run, OrchestratorRunState.FAILED, step_id, failure)
        if isinstance(fetch, (BranchFetchRefused, BranchFetchOffBranch)):
            return self._send_back(run, step_id, fetch) if handed_over else None
        if fetch.head is not None:
            self._runs.record_head(run.id, fetch.head, handed_over=handed_over)
        return None

    def _send_back(
        self, run: OrchestratorRun, step_id: str, fetch: BranchFetchRefused | BranchFetchOffBranch
    ) -> OrchestratorRun:
        attempts = self._runs.step_sessions(run.id)
        exhausted = self._exhausted(run, attempts, step_id, fetch.kind)
        if exhausted is not None:
            return exhausted
        spec = read_profile(self._snapshots, run.snapshot_id)
        step = next(step for step in spec.steps if step.id == step_id)
        explain = refused_prompt if isinstance(fetch, BranchFetchRefused) else off_branch_prompt
        prompt = explain(step.prompt, fetch.report)
        return self._hand_on(run, spec, step.validated_copy(prompt=prompt), attempts[-1])

    def _exhausted(
        self,
        run: OrchestratorRun,
        attempts: list[Session],
        step_id: str,
        cause: RoundsCause,
    ) -> OrchestratorRun | None:
        link = OrchestratorLink(run_id=run.id, step_id=step_id)
        rounds = sum(attempt.orchestrator == link for attempt in attempts)
        if rounds < MAX_WORK_ROUNDS:
            return None
        failure = RoundsExhaustedReason(step_id=step_id, rounds=rounds, cause=cause)
        return self._state(run, OrchestratorRunState.FAILED, step_id, failure)

    def _advance(self, run: OrchestratorRun, *, approved: bool = False) -> OrchestratorRun:
        attempts = self._runs.step_sessions(run.id)
        if not attempts:
            return self._start_lost_step(run)
        previous = attempts[-1]
        link = previous.orchestrator
        if link is None:
            raise ValueError("Orchestrator session is missing its step link")
        held = self._held(run, previous, link.step_id)
        if held is not None:
            return held
        spec = read_profile(self._snapshots, run.snapshot_id)
        steps = {step.id: step for step in spec.steps}
        step = steps[link.step_id]
        succeeded = previous.state == SessionState.COMPLETED
        target = step.on_success if succeeded else step.on_failure
        if target == DONE and succeeded:
            return self._finish_work(run, spec, step, (attempts, approved))
        if succeeded and step.human_gate and not approved:
            return self._state(run, OrchestratorRunState.WAITING_INPUT, step.id)
        if target == DONE:
            failure = StepFailedReason(step_id=step.id)
            return self._state(run, OrchestratorRunState.FAILED, None, failure)
        next_step = steps[target]
        if _retries_exhausted(spec, next_step, run, attempts):
            failure = RetriesExhaustedReason(step_id=target)
            return self._state(run, OrchestratorRunState.FAILED, target, failure)
        return self._hand_on(run, spec, next_step, previous)

    def _finish_work(
        self,
        run: OrchestratorRun,
        spec: OrchestratorSpec,
        step: OrchestratorStep,
        attempted: tuple[list[Session], bool],
    ) -> OrchestratorRun:
        attempts, approved = attempted
        facts = self._runs.run_facts(run.id)
        outcome = work_outcome(facts) if self._hooks.is_checked(run.id) else WorkOutcome.FINISH
        if outcome == WorkOutcome.WAIT_FOR_CHECKS:
            return run
        if outcome == WorkOutcome.FINISH:
            if step.human_gate and not approved:
                return self._state(run, OrchestratorRunState.WAITING_INPUT, step.id)
            return self._state(run, OrchestratorRunState.COMPLETED, None)
        exhausted = self._exhausted(run, attempts, step.id, "checks")
        if exhausted is not None:
            return exhausted
        if facts.head is None:
            raise ValueError("A red verdict needs a commit")
        log = self._hooks.check_log(run.id, facts.head)
        prompt = rework_prompt(step.prompt, facts.head, log)
        return self._hand_on(run, spec, step.validated_copy(prompt=prompt), attempts[-1])

    def _hand_on(
        self,
        run: OrchestratorRun,
        spec: OrchestratorSpec,
        step: OrchestratorStep,
        previous: Session,
    ) -> OrchestratorRun:
        if not self._execution.is_available():
            return run
        workspace = self._sessions.host.storage.workspace(previous)
        stage = partial(_copy_artifacts, self._sessions.artifact_directory(previous.id))
        return self._launch(
            run,
            spec,
            _StepStart(step, str(workspace), SharedWorkspace(stage)),
        )
