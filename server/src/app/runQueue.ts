import type { Executors } from '../core/executor.ts';
import { newId } from '../core/ids.ts';
import type { Locks } from '../core/lock.ts';
import { create } from '../core/model.ts';
import { ConfigSnapshot, sha256Of } from '../core/project.ts';
import type { ClockPort } from '../core/providers.ts';
import type { OrchestratorRepositoryPort, ProjectRepositoryPort, SnapshotRepositoryPort } from '../core/repositories.ts';
import { OrchestratorRun, type OrchestratorRunState } from '../core/run.ts';
import { freePlaces, type RunLoad } from '../core/runCapacity.ts';
import { type RunProfile, WORK_STEP } from '../core/runProfile.ts';
import type { QueueHold } from '../core/starts.ts';
import { type SessionState, WORKING_STATES } from '../core/stateMachine.ts';
import type { NodeStates } from './nodes.ts';
import { type QueueGate, QueueRound, type ShownHolds } from './queueGate.ts';
import type { RunLaunches } from './runLaunches.ts';
import { readProfile } from './runProfiles.ts';
import type { RunStates } from './runStates.ts';
import type { StartGate } from './starting.ts';

export const MAX_WORKING_RUNS = 3;
const NOTHING_HELD: ShownHolds = { holds: [], runs: new Map() };

interface QueueParts {
  readonly runs: OrchestratorRepositoryPort;
  readonly snapshots: SnapshotRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly executors: Executors;
  readonly nodes: NodeStates;
  readonly starts: StartGate;
  readonly turns: Locks;
  readonly gate: QueueGate;
  readonly states: RunStates;
  readonly launches: RunLaunches;
  readonly clock: ClockPort;
}

export interface NewRun {
  readonly node_id: string;
  readonly project_id: string;
  readonly key: string | null;
  readonly tags: readonly string[];
}

type Outcome = 'started' | 'held' | 'node_is_away' | 'not_taken';

function loadOf(run: OrchestratorRunState, step: SessionState | null): RunLoad {
  const goesOnAgain = run === 'paused_limit' && step !== null && WORKING_STATES.has(step);
  return [goesOnAgain ? 'running' : run, step];
}

export class RunQueue {
  readonly #parts: QueueParts;
  readonly #shown = new Map<string, ShownHolds>();

  constructor(parts: QueueParts) {
    this.#parts = parts;
  }

  queueHolds(nodeId: string): readonly QueueHold[] {
    return (this.#shown.get(nodeId) ?? NOTHING_HELD).holds;
  }

  heldRuns(nodeId: string): ReadonlyMap<string, QueueHold> {
    return (this.#shown.get(nodeId) ?? NOTHING_HELD).runs;
  }

  async start(profile: RunProfile, wanted: NewRun): Promise<OrchestratorRun> {
    const { projects, nodes, starts, turns } = this.#parts;
    projects.getProject(wanted.project_id);
    await nodes.requireAvailable(wanted.node_id);
    const run = this.#newRun(profile, wanted);
    return turns.hold(run.node_id, () => starts.starting(() => this.#enter(run, profile, wanted.tags)));
  }

  tick(nodeId: string, moveOn: () => Promise<void>): Promise<void> {
    return this.#parts.turns.hold(nodeId, async () => {
      this.#reconcileStarted(nodeId);
      await moveOn();
      await this.#startQueued(nodeId);
    });
  }

  #newRun(profile: RunProfile, { node_id, project_id, key }: NewRun): OrchestratorRun {
    const { clock, snapshots } = this.#parts;
    const payload_json = JSON.stringify(profile);
    const now = clock.now();
    const snapshot = snapshots.saveOrGetSnapshot(
      create(ConfigSnapshot, { id: newId(), kind: 'orchestrator', payload_json, sha256: sha256Of(payload_json), created_at: now }),
    );
    return create(OrchestratorRun, {
      id: key ?? newId(),
      project_id,
      node_id,
      snapshot_id: snapshot.id,
      name: profile.name,
      current_step_id: WORK_STEP,
      state: 'queued',
      created_at: now,
      updated_at: now,
    });
  }

  async #enter(run: OrchestratorRun, profile: RunProfile, tags: readonly string[]): Promise<OrchestratorRun> {
    const { runs, gate, launches } = this.#parts;
    const lineIsEmpty = this.#queued(run.node_id).length === 0;
    runs.createRun(run, tags);
    const mayStart = lineIsEmpty && this.#freePlaces(run.node_id) > 0 && !this.#hasPausedRun(run.node_id);
    if (!mayStart) return run;
    const round = new QueueRound(gate, run.node_id);
    if (await round.isHeld({ provider: profile.provider, session_id: null, run_id: null })) return run;
    try {
      const start = await launches.firstStart(run, profile);
      if (start.kind !== 'start') return run;
      const started = await launches.launch({ run, profile, start, mayStart: () => this.#mayTakePlace(run) });
      return started ?? run;
    } catch (error) {
      launches.failUnstarted(run, error);
      throw error;
    }
  }

  #reconcileStarted(nodeId: string): void {
    const { runs, states } = this.#parts;
    for (const run of this.#queued(nodeId)) {
      if (runs.stepSessions(run.id).length > 0) states.change(run, { state: 'running', step_id: run.current_step_id });
    }
  }

  async #startQueued(nodeId: string): Promise<void> {
    const queued = this.#queued(nodeId);
    const free = queued.length === 0 ? 0 : this.#freePlaces(nodeId);
    if (free <= 0 || !(await this.#isAvailable(nodeId))) {
      this.#shown.set(nodeId, NOTHING_HELD);
      return;
    }
    const round = new QueueRound(this.#parts.gate, nodeId);
    try {
      await this.#launchQueued(round, queued, free);
    } finally {
      this.#shown.set(nodeId, round.shown());
    }
  }

  async #launchQueued(round: QueueRound, queued: readonly OrchestratorRun[], places: number): Promise<void> {
    let free = places;
    for (const run of queued) {
      const outcome = await this.#tryToStart(round, run);
      if (outcome === 'held') continue;
      if (outcome === 'started') free -= 1;
      if (outcome === 'node_is_away' || Math.min(free, this.#freePlaces(run.node_id)) <= 0) {
        round.nothingWaitsForAHold();
        return;
      }
    }
  }

  async #tryToStart(round: QueueRound, run: OrchestratorRun): Promise<Outcome> {
    const { snapshots, launches } = this.#parts;
    try {
      const profile = readProfile(snapshots, run);
      const start = await launches.firstStart(run, profile);
      if (start.kind !== 'start') {
        round.hold(run.id, start);
        return 'held';
      }
      if (await round.isHeld({ provider: profile.provider, session_id: start.session_id, run_id: run.id })) return 'held';
      if (!(await this.#isAvailable(run.node_id))) return 'node_is_away';
      const started = await launches.launch({ run, profile, start, mayStart: () => this.#mayTakePlace(run) });
      return started === null ? 'not_taken' : 'started';
    } catch (error) {
      launches.failUnstarted(run, error);
      return 'not_taken';
    }
  }

  #mayTakePlace({ id, node_id }: OrchestratorRun): boolean {
    const { runs } = this.#parts;
    return runs.getRun(id).state === 'queued' && runs.stepSessions(id).length === 0 && this.#freePlaces(node_id) > 0;
  }

  #queued(nodeId: string): OrchestratorRun[] {
    return this.#parts.runs.listQueuedRuns().filter(({ node_id }) => node_id === nodeId);
  }

  #running(nodeId: string): OrchestratorRun[] {
    return this.#parts.runs.listRunningRuns().filter(({ node_id }) => node_id === nodeId);
  }

  #hasPausedRun(nodeId: string): boolean {
    return this.#running(nodeId).some(({ state }) => state === 'paused_limit');
  }

  #freePlaces(nodeId: string): number {
    const { runs, nodes } = this.#parts;
    const loads = this.#running(nodeId).map(({ id, state }) => loadOf(state, runs.stepSessions(id).at(-1)?.state ?? null));
    return freePlaces(nodes.runsAtOnce(nodeId), loads);
  }

  #isAvailable(nodeId: string): Promise<boolean> {
    return this.#parts.executors.of(nodeId).node.isAvailable();
  }
}
