import hashlib
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import partial
from threading import RLock
from uuid import UUID, uuid4

from nightdokk.app.node_watch import require_node
from nightdokk.app.queue_gate import QueueGate, QueueRound
from nightdokk.app.run_profiles import ProfileUnreadableError, read_profile
from nightdokk.app.sessions import SessionService
from nightdokk.app.step_artifacts import copy_artifacts
from nightdokk.app.stopping import StoppingError
from nightdokk.app.workspaces import CloneSource, SharedWorkspace
from nightdokk.core.approvals import require_moved, require_open_approval
from nightdokk.core.models import (
    BranchFetch,
    BranchFetchFailed,
    BranchFetchFailedReason,
    BranchFetchRefused,
    ConfigSnapshot,
    LaunchFailedReason,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    ProfileUnreadableReason,
    RoundsCause,
    RoundsExhaustedReason,
    Session,
    StepFailedReason,
    WorkflowFailure,
)
from nightdokk.core.ports import (
    OrchestratorRepositoryPort,
    ProjectRepositoryPort,
    SnapshotRepositoryPort,
)
from nightdokk.core.queue_holds import QueueHold
from nightdokk.core.run_capacity import free_places
from nightdokk.core.run_profile import WORK_STEP, RunProfile
from nightdokk.core.run_stages import (
    MAX_WORK_ROUNDS,
    WorkOutcome,
    refused_prompt,
    rework_prompt,
    transition_run,
    work_outcome,
)
from nightdokk.core.run_start import UNNAMED, NewRun
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

_logger = logging.getLogger(__name__)
_OVER = (OrchestratorRunState.COMPLETED, OrchestratorRunState.CANCELLED)
_START_ERRORS = (LookupError, ValueError, OSError, RuntimeError)


@dataclass(frozen=True)
class OrchestratorRepositories:
    runs: OrchestratorRepositoryPort
    snapshots: SnapshotRepositoryPort
    projects: ProjectRepositoryPort


@dataclass(frozen=True)
class StepHooks:
    fetch_branch: Callable[[UUID], BranchFetch | None]
    check_log: Callable[[UUID, str], str | None]
    is_checked: Callable[[UUID], bool]


@dataclass(frozen=True)
class Placement:
    node_id: UUID
    capacity: int
    gate: QueueGate


@dataclass(frozen=True)
class _WorkStart:
    prompt: str
    source_ref: str
    source: CloneSource | SharedWorkspace | None
    needs_graphics: bool = False
    session_id: UUID = field(default_factory=uuid4)


class OrchestratorRunner:
    def __init__(
        self,
        *,
        repositories: OrchestratorRepositories,
        sessions: SessionService,
        placement: Placement,
        hooks: StepHooks,
    ) -> None:
        self._sessions = sessions
        self._runs = repositories.runs
        self._snapshots = repositories.snapshots
        self._projects = repositories.projects
        self._node_id = placement.node_id
        self._capacity = placement.capacity
        self._gate = placement.gate
        self._hooks = hooks
        self._execution = sessions.host.execution
        self._clock = sessions.host.clock
        self._lock = RLock()
        self.queue_holds: tuple[QueueHold, ...] = ()

    def start(
        self,
        profile: RunProfile,
        project_id: UUID,
        new: NewRun = UNNAMED,
    ) -> OrchestratorRun:
        self._projects.get_project(project_id)
        require_node(self._execution)
        payload = profile.model_dump_json()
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
            id=new.id or uuid4(),
            project_id=project_id,
            node_id=self._node_id,
            snapshot_id=snapshot.id,
            name=profile.name,
            current_step_id=WORK_STEP,
            state=OrchestratorRunState.QUEUED,
            created_at=now,
            updated_at=now,
        )
        with self._lock, self._sessions.starts.starting():
            line_is_empty = not self._runs.list_queued_runs()
            self._runs.create_run(run, new.tags)
            may_start = line_is_empty and self._free_places() > 0 and not self._has_paused_run()
            if not may_start or QueueRound(self._gate).is_held(profile.provider):
                return run
            try:
                return self._launch(run, profile, self._first_start(run, profile))
            except _START_ERRORS as exc:
                self._fail_unstarted(run, exc)
                raise

    def _has_paused_run(self) -> bool:
        states = (run.state for run in self._runs.list_running_runs())
        return OrchestratorRunState.PAUSED_LIMIT in states

    def _free_places(self) -> int:
        loads = (
            (run.state, self._latest_step_state(run)) for run in self._runs.list_running_runs()
        )
        return free_places(self._capacity, loads)

    def _latest_step_state(self, run: OrchestratorRun) -> SessionState | None:
        attempts = self._runs.step_sessions(run.id)
        return attempts[-1].state if attempts else None

    def _first_start(self, run: OrchestratorRun, profile: RunProfile) -> _WorkStart:
        project = self._projects.get_project(run.project_id)
        return _WorkStart(
            profile.prompt,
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
        queued = self._runs.list_queued_runs()
        free = self._free_places() if queued else 0
        if free <= 0 or not self._execution.is_available():
            self.queue_holds = ()
            return
        round_ = QueueRound(self._gate)
        try:
            self._launch_queued(round_, queued, free)
        finally:
            self.queue_holds = tuple(dict.fromkeys(round_.holds))

    def _launch_queued(self, round_: QueueRound, queued: list[OrchestratorRun], free: int) -> None:
        for run in queued:
            try:
                profile = read_profile(self._snapshots, run)
                start = self._first_start(run, profile)
                if round_.is_held(profile.provider, start.session_id):
                    continue
                if not self._execution.is_available():
                    round_.holds.clear()
                    break
                self._launch(run, profile, start)
            except _START_ERRORS as exc:
                self._fail_unstarted(run, exc)
                continue
            free -= 1
            if free <= 0:
                round_.holds.clear()
                break

    def _start_lost_step(self, run: OrchestratorRun) -> OrchestratorRun:
        if not self._execution.is_available():
            return run
        try:
            profile = read_profile(self._snapshots, run)
            if not self._sessions.sign_ins.may_start(profile.provider, None):
                return self._state(run, OrchestratorRunState.QUEUED, run.current_step_id)
            return self._launch(run, profile, self._first_start(run, profile))
        except _START_ERRORS as exc:
            self._fail_unstarted(run, exc)
            return self._runs.get_run(run.id)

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
        self, run: OrchestratorRun, profile: RunProfile, start: _WorkStart
    ) -> OrchestratorRun:
        step_id = run.current_step_id or WORK_STEP
        now = self._clock.now()
        session = Session(
            id=start.session_id,
            node_id=run.node_id,
            project_id=run.project_id,
            snapshot_id=run.snapshot_id,
            orchestrator=OrchestratorLink(run_id=run.id, step_id=step_id),
            title=f"{run.name}: {step_id}",
            provider=profile.provider,
            agent=profile.agent,
            mode=profile.mode,
            source_ref=start.source_ref,
            branch_name=f"nightdokk/{run.id}",
            needs_graphics=start.needs_graphics,
            state=SessionState.QUEUED,
            created_at=now,
            updated_at=now,
        )
        with self._sessions.starts.starting():
            run = self._state(run, OrchestratorRunState.RUNNING, step_id)
            try:
                self._sessions.start(session, start.prompt, source=start.source)
            except (LookupError, ValueError, OSError, RuntimeError) as exc:
                failure = LaunchFailedReason(step_id=step_id, error=str(exc))
                self._state(run, OrchestratorRunState.FAILED, step_id, failure)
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
            if run.state == OrchestratorRunState.COMPLETED:
                raise ValueError("The run is completed, so it cannot be cancelled")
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
        if isinstance(fetch, BranchFetchRefused):
            return self._send_back(run, step_id, fetch.report) if handed_over else None
        if fetch.head is not None:
            self._runs.record_head(run.id, fetch.head, handed_over=handed_over)
        return None

    def _send_back(self, run: OrchestratorRun, step_id: str, report: str) -> OrchestratorRun:
        attempts = self._runs.step_sessions(run.id)
        exhausted = self._exhausted(run, attempts, step_id, "forbidden_mention")
        if exhausted is not None:
            return exhausted
        profile = read_profile(self._snapshots, run)
        prompt = refused_prompt(profile.prompt, report)
        return self._hand_on(run, profile, prompt, attempts[-1])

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
        run = run.validated_copy(current_step_id=link.step_id)
        held = self._held(run, previous, link.step_id)
        if held is not None:
            return held
        profile = read_profile(self._snapshots, run)
        if previous.state != SessionState.COMPLETED:
            failure = StepFailedReason(step_id=link.step_id)
            return self._state(run, OrchestratorRunState.FAILED, None, failure)
        return self._finish_work(run, profile, attempts, approved=approved)

    def _finish_work(
        self, run: OrchestratorRun, profile: RunProfile, attempts: list[Session], *, approved: bool
    ) -> OrchestratorRun:
        step_id = run.current_step_id or WORK_STEP
        facts = self._runs.run_facts(run.id)
        outcome = work_outcome(facts) if self._hooks.is_checked(run.id) else WorkOutcome.FINISH
        if outcome == WorkOutcome.WAIT_FOR_CHECKS:
            return run
        if outcome == WorkOutcome.FINISH:
            if profile.needs_approval and not approved:
                return self._state(run, OrchestratorRunState.WAITING_INPUT, step_id)
            return self._state(run, OrchestratorRunState.COMPLETED, None)
        exhausted = self._exhausted(run, attempts, step_id, "checks")
        if exhausted is not None:
            return exhausted
        if facts.head is None:
            raise ValueError("A red verdict needs a commit")
        log = self._hooks.check_log(run.id, facts.head)
        prompt = rework_prompt(profile.prompt, facts.head, log)
        return self._hand_on(run, profile, prompt, attempts[-1])

    def _hand_on(
        self, run: OrchestratorRun, profile: RunProfile, prompt: str, previous: Session
    ) -> OrchestratorRun:
        if not self._execution.is_available():
            return run
        workspace = self._sessions.host.storage.workspace(previous)
        stage = partial(copy_artifacts, self._sessions.artifact_directory(previous.id))
        source = SharedWorkspace(stage)
        start = _WorkStart(prompt, str(workspace), source, previous.needs_graphics)
        return self._launch(run, profile, start)
