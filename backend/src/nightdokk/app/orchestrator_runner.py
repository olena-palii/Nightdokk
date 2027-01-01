import hashlib
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from functools import partial
from pathlib import Path
from threading import RLock
from uuid import UUID, uuid4

from nightdokk.app.node_watch import require_node
from nightdokk.app.queue_gate import QueueGate, QueueRound
from nightdokk.app.run_profiles import ProfileUnreadableError, read_profile
from nightdokk.app.run_remarks import RunRemarks
from nightdokk.app.sessions import SessionService
from nightdokk.app.step_artifacts import copy_artifacts
from nightdokk.app.stopping import StoppingError
from nightdokk.app.workspaces import CloneSource, SharedWorkspace
from nightdokk.core.approvals import require_moved, require_open_approval
from nightdokk.core.models import (
    BranchFetch,
    BranchFetchDone,
    ConfigSnapshot,
    LaunchFailedReason,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    Session,
    StepFailedReason,
    WorkflowFailure,
)
from nightdokk.core.next_move import (
    AskForApproval,
    Cancel,
    Complete,
    ContinueWork,
    Fail,
    Follow,
    MoveFacts,
    Publish,
    SettledMove,
    StartNewAgent,
    StartWork,
    Wait,
    WorkFacts,
    next_move,
)
from nightdokk.core.ports import (
    NodeUnavailableError,
    ProjectRepositoryPort,
    SnapshotRepositoryPort,
)
from nightdokk.core.queue_holds import QueueHold
from nightdokk.core.run_capacity import free_places
from nightdokk.core.run_ports import OrchestratorRepositoryPort
from nightdokk.core.run_profile import WORK_STEP, RunProfile
from nightdokk.core.run_pull_requests import NoPullRequests, RunPullRequestsPort
from nightdokk.core.run_returns import (
    ReturnReason,
    RunReturn,
    TakenOver,
    in_one_line,
    reason_of,
    returns_in_a_row,
    run_return,
)
from nightdokk.core.run_stages import (
    MENTION_IS_GONE,
    new_agent_prompt,
    transition_run,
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
    pull_requests: RunPullRequestsPort = field(default_factory=NoPullRequests)
    run_source: Callable[[UUID], Path | QueueHold | None] = lambda _: None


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


def _lost_remark(last: Session, returns: Sequence[RunReturn]) -> ReturnReason | None:
    if not returns or not last.recovery.conversation_lost:
        return None
    continued = returns[-1].session_id == last.id and not returns[-1].new_agent
    return reason_of(returns[-1]) if continued else None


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
                start = self._first_start(run, profile)
                return run if isinstance(start, QueueHold) else self._launch(run, profile, start)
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

    def _first_start(self, run: OrchestratorRun, profile: RunProfile) -> _WorkStart | QueueHold:
        if run.source_ref is not None:
            return _WorkStart(profile.prompt, run.source_ref, None)
        folder = self._hooks.run_source(run.id)
        if isinstance(folder, QueueHold):
            return folder
        folder = folder or self._projects.get_project(run.project_id).repo_path
        return _WorkStart(profile.prompt, str(folder), CloneSource(folder))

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
                if isinstance(start, QueueHold):
                    round_.holds.append(start)
                    continue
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

            def end_run() -> None:
                if state == OrchestratorRunState.CANCELLED:
                    self._hooks.pull_requests.stop_merge(run.id)
                self._runs.update_run(updated)

            self._sessions.archive_steps(steps, end_run)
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
            title=run.name,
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
            for run in (*self._runs.list_running_runs(), *self._waiting_for_github()):
                try:
                    self._move_on(run)
                except StoppingError:
                    raise
                except Exception:
                    _logger.exception("Workflow run %s could not move on", run.id)
            self._start_queued()

    def _waiting_for_github(self) -> list[OrchestratorRun]:
        waiting = self._runs.list_waiting_runs()
        return [run for run in waiting if self._is_on_github(run.id)]

    def _is_on_github(self, run_id: UUID) -> bool:
        return self._hooks.pull_requests.facts(run_id, None) is not None

    def approve(self, run_id: UUID, session_id: UUID) -> OrchestratorRun:
        with self._lock, self._sessions.starts.starting():
            run = self._runs.get_run(run_id)
            if self._is_on_github(run_id):
                raise ValueError("This run is approved with Approve & merge")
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
        attempts = self._runs.step_sessions(run.id)
        link = attempts[-1].orchestrator if attempts else None
        if link is not None:
            run = run.validated_copy(current_step_id=link.step_id)
        facts = self._facts(run, attempts)
        pull_request = self._hooks.pull_requests.facts(run.id, facts.commits.head)
        facts = replace(facts, approved=approved, pull_request=pull_request)
        move = next_move(facts)
        if not isinstance(move, StartWork | ContinueWork | StartNewAgent):
            return self._carry_out(run, facts.step_id, move)
        if not self._execution.is_available():
            return run
        match move:
            case StartWork():
                return self._start_lost_work(run)
            case ContinueWork(reason):
                return self._continue_work(run, reason, attempts[-1])
            case StartNewAgent():
                return self._start_new_agent(run, move, attempts[-1])

    def _facts(self, run: OrchestratorRun, attempts: list[Session]) -> MoveFacts:
        step_id = run.current_step_id or WORK_STEP
        if not attempts:
            return MoveFacts(run.state, step_id, None)
        last = attempts[-1]
        returns = self._runs.list_returns(run.id)
        facts = MoveFacts(run.state, step_id, WorkFacts(last.state), len(returns))
        if last.state not in TERMINAL_STATES:
            return facts
        if last.branch_fetch is None and self._may_still_run(last.id):
            return replace(facts, work=WorkFacts(last.state, may_still_run=True))
        if last.state == SessionState.CANCELLED:
            return facts
        fetch = self._hooks.fetch_branch(last.id)
        if isinstance(fetch, BranchFetchDone) and fetch.head is not None:
            handed_over = last.state == SessionState.COMPLETED
            self._runs.record_head(run.id, fetch.head, handed_over=handed_over)
        commits = self._runs.run_facts(run.id)
        facts = replace(
            facts,
            work=WorkFacts(
                last.state,
                fetch=fetch,
                has_conversation=last.provider_session_id is not None,
                lost_remark=_lost_remark(last, returns),
            ),
            commits=commits,
            returns=returns_in_a_row(returns, commits.checks_passed),
            is_checked=self._hooks.is_checked(run.id),
        )
        try:
            profile = read_profile(self._snapshots, run)
        except ProfileUnreadableError as exc:
            return replace(facts, profile_error=exc.error)
        return replace(facts, needs_approval=profile.needs_approval)

    def _may_still_run(self, session_id: UUID) -> bool:
        try:
            containers = self._sessions.containers.of_session(session_id)
            return any(container.running for container in containers)
        except (OSError, RuntimeError):
            if self._execution.is_available():
                raise
            return True

    def _carry_out(self, run: OrchestratorRun, step_id: str, move: SettledMove) -> OrchestratorRun:
        match move:
            case Wait():
                return run
            case Follow(state):
                return self._state(run, state, step_id)
            case Publish(commit):
                self._hooks.pull_requests.add(run.id, commit)
                return run
            case AskForApproval() if run.state == OrchestratorRunState.WAITING_INPUT:
                return run
            case AskForApproval():
                return self._state(run, OrchestratorRunState.WAITING_INPUT, step_id)
            case Complete():
                return self._state(run, OrchestratorRunState.COMPLETED, None)
            case Cancel():
                return self._state(run, OrchestratorRunState.CANCELLED, None)
            case Fail(reason):
                shown = None if isinstance(reason, StepFailedReason) else step_id
                return self._state(run, OrchestratorRunState.FAILED, shown, reason)

    def _start_lost_work(self, run: OrchestratorRun) -> OrchestratorRun:
        try:
            profile = read_profile(self._snapshots, run)
            if not self._sessions.sign_ins.may_start(profile.provider, None):
                return self._state(run, OrchestratorRunState.QUEUED, run.current_step_id)
            start = self._first_start(run, profile)
            if isinstance(start, QueueHold):
                return self._state(run, OrchestratorRunState.QUEUED, run.current_step_id)
            return self._launch(run, profile, start)
        except _START_ERRORS as exc:
            self._fail_unstarted(run, exc)
            return self._runs.get_run(run.id)

    def _remark(self, run: OrchestratorRun, reason: ReturnReason, session: Session) -> str:
        remarks = RunRemarks(self._hooks.check_log, self._hooks.pull_requests)
        artifacts = self._sessions.artifact_directory(session.id)
        return remarks.write(run.id, reason, self._runs.run_facts(run.id), artifacts)

    def _save_return(self, run: OrchestratorRun, reason: ReturnReason, taken: TakenOver) -> None:
        number, now = len(self._runs.list_returns(run.id)) + 1, self._clock.now()
        self._runs.add_return(run_return(reason, number, taken, now))
        self._hooks.pull_requests.sent_back(run.id)

    def _continue_work(
        self, run: OrchestratorRun, reason: ReturnReason, session: Session
    ) -> OrchestratorRun:
        if self._may_still_run(session.id):
            return run
        step_id = run.current_step_id or WORK_STEP
        save = partial(self._save_return, run, reason, TakenOver(session, new_agent=False))
        with self._sessions.starts.starting():
            try:
                self._sessions.continue_work(session, self._remark(run, reason, session), save)
            except _START_ERRORS as exc:
                if isinstance(exc, NodeUnavailableError) or self._may_still_run(session.id):
                    return run
                failure = LaunchFailedReason(step_id=step_id, error=str(exc))
                return self._state(run, OrchestratorRunState.FAILED, step_id, failure)
            return self._state(run, OrchestratorRunState.RUNNING, step_id)

    def _start_new_agent(
        self, run: OrchestratorRun, move: StartNewAgent, previous: Session
    ) -> OrchestratorRun:
        profile = read_profile(self._snapshots, run)
        returns = self._runs.list_returns(run.id)
        past = returns if move.is_return or move.is_settled else returns[:-1]
        earlier = [in_one_line(each) for each in past]
        reasons = () if move.is_settled else (move.reason, move.refused_since)
        remarks = [self._remark(run, reason, previous) for reason in reasons if reason]
        if move.is_settled:
            remarks = [MENTION_IS_GONE]
        known = self._runs.run_facts(run.id).head
        prompt = new_agent_prompt(profile.prompt, known, earlier, remarks)
        workspace = self._sessions.host.storage.workspace(previous)
        stage = partial(copy_artifacts, self._sessions.artifact_directory(previous.id))

        def save_return(session: Session) -> None:
            if move.is_return:
                self._save_return(run, move.reason, TakenOver(session, new_agent=True))

        source = SharedWorkspace(stage, save_return)
        start = _WorkStart(prompt, str(workspace), source, previous.needs_graphics)
        return self._launch(run, profile, start)
