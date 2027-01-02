import { QueueGate } from '../app/queueGate.ts';
import { RunLaunches } from '../app/runLaunches.ts';
import { MAX_WORKING_RUNS, RunQueue } from '../app/runQueue.ts';
import { RunStarter } from '../app/runStarts.ts';
import { RunStates } from '../app/runStates.ts';
import type { RunSources } from '../app/runs.ts';
import type { SessionsForRuns, SignInQuestions, StartOptions } from '../app/sessions.ts';
import {
  DiskFullError,
  ExecutorFailedError,
  NodeUnavailableError,
  StoppingError,
  UnknownProviderError,
  UnsavedFailedStartError,
} from '../core/errors.ts';
import type { Executor, Executors } from '../core/executor.ts';
import { Locks } from '../core/lock.ts';
import { create } from '../core/model.ts';
import type { OrchestratorRunState } from '../core/run.ts';
import { RunProfile } from '../core/runProfile.ts';
import { changeSession, Recovery, type Session } from '../core/session.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import { later, type Time } from '../core/time.ts';
import type { LimitWindow } from '../core/usage.ts';
import { SqliteProjectRepository, SqliteSnapshotRepository } from '../database/catalog.ts';
import { inserted, sql } from '../database/sql.ts';
import { ID, idOf, NOW } from './samples.ts';
import { storedRuns } from './storedRuns.ts';

export const WORK = create(RunProfile, {
  version: 2,
  name: 'build',
  provider: 'codex',
  mode: 'autonomous',
  agent: 'coder',
  prompt: 'Implement it.',
  needs_approval: false,
});
export const OTHER = create(RunProfile, { ...WORK, provider: 'claude' });
export const MINUTE = 60_000;
export const SECOND_NODE = idOf(2);

const NOT_HELD: SignInQuestions['queueHold'] = () => null;

type Call =
  | 'isAvailable'
  | 'hasImage'
  | 'checkFreeSpace'
  | 'serverDisk'
  | 'folderOf'
  | 'start'
  | 'mayStillRun'
  | 'fetchBranch'
  | 'continueWork'
  | 'facts'
  | 'remarks'
  | 'readLog';

export class PretendComputer {
  available = true;
  diskFull = false;
  imageMissing = false;
  readonly asked: Call[] = [];
  during: (call: Call) => unknown = () => undefined;

  async answer<T>(call: Call, value: () => T): Promise<T> {
    this.asked.push(call);
    await this.during(call);
    return value();
  }

  readonly node = {
    isAvailable: () => this.answer('isAvailable', () => this.available),
    hasImage: () => this.answer('hasImage', () => !this.imageMissing),
    checkFreeSpace: () => this.answer('checkFreeSpace', () => this.#requireSpace()),
  };

  #requireSpace(): number {
    if (this.diskFull) throw new DiskFullError('disk full');
    return 1;
  }
}

interface Launched {
  readonly session: Session;
  readonly prompt: string;
  readonly options: StartOptions;
}

export class RunWorld {
  readonly stored = storedRuns();
  readonly runs = this.stored.runs;
  readonly sessions = this.stored.sessions;
  readonly projects = new SqliteProjectRepository(this.stored.database);
  readonly snapshots = new SqliteSnapshotRepository(this.stored.database);
  readonly computer = new PretendComputer();
  readonly launched: Launched[] = [];
  readonly containers: string[] = [];
  readonly archived: string[] = [];
  readonly order: string[] = [];
  readonly stoppedMerges: string[] = [];
  readonly limits: LimitWindow[] = [];
  readonly signInHold = { of: NOT_HELD };
  folderOf: RunSources['folderOf'] = () => Promise.resolve('owner');
  providers: ReadonlySet<string> = new Set(['codex']);
  passed = 0;
  isStopping = false;
  failNextStart: Error | null = null;
  limitReads = 0;

  readonly clock = { now: (): Time => later(NOW, this.passed) };
  readonly turns = new Locks('other');
  readonly nodes = {
    isRecovered: () => true,
    isDown: () => !this.computer.available,
    runsAtOnce: () => MAX_WORKING_RUNS,
    requireAvailable: async () => {
      if (!(await this.computer.node.isAvailable())) throw new NodeUnavailableError();
    },
  };
  readonly starts: SessionsForRuns['starts'] = {
    isStopping: false,
    starting: async (work) => {
      if (this.isStopping) throw new StoppingError();
      return work();
    },
    stop: () => ({ deadline: 0 }),
    holdStop: () => () => undefined,
    allStartsEnded: () => Promise.resolve(true),
  };
  readonly states = new RunStates({
    runs: this.runs,
    sessions: { archiveSteps: (ids, endRun) => this.#archive(ids, endRun) },
    pullRequests: { stopMerge: (runId) => void this.stoppedMerges.push(runId) },
    clock: this.clock,
  });
  readonly executors: Executors = { of: () => ({ node: this.computer.node }) as unknown as Executor };
  readonly gate = new QueueGate({
    executors: this.executors,
    serverDisk: { checkFreeSpace: () => this.computer.answer('serverDisk', () => undefined) },
    sessions: {
      listRunningSessions: () => {
        this.limitReads += 1;
        return this.sessions.listRunningSessions();
      },
      listResumableSessions: () => this.sessions.listResumableSessions(),
    },
    limits: { listLimits: () => this.limits },
    signIns: { mayStart: () => true, queueHold: (provider, sessionId) => this.signInHold.of(provider, sessionId) },
    clock: this.clock,
    image: 'test-image',
  });
  readonly launches = new RunLaunches({
    runs: this.runs,
    projects: this.projects,
    sessions: { starts: this.starts, start: (session, prompt, options) => this.#start({ session, prompt, options }) },
    sources: { folderOf: (run) => this.folderOf(run) },
    states: this.states,
    clock: this.clock,
  });
  readonly queue = new RunQueue({
    runs: this.runs,
    snapshots: this.snapshots,
    projects: this.projects,
    executors: this.executors,
    nodes: this.nodes,
    starts: this.starts,
    turns: this.turns,
    gate: this.gate,
    states: this.states,
    launches: this.launches,
    clock: this.clock,
  });
  readonly starter = new RunStarter({
    queue: this.queue,
    runs: this.runs,
    projects: this.projects,
    home: '/projects/demo',
    nodeId: ID,
  });

  constructor() {
    const { runs } = this;
    const createRun = runs.createRun.bind(runs);
    runs.createRun = (run, tags) => {
      createRun(run, tags);
      this.order.push(run.id);
    };
    this.stored.database.run(sql`PRAGMA synchronous = OFF`);
  }

  async start(profile = WORK, node_id = ID): Promise<string> {
    return (await this.queue.start(profile, { node_id, project_id: ID, key: null, tags: [] })).id;
  }

  async startMany(count: number, profile = WORK): Promise<string[]> {
    const ids: string[] = [];
    while (ids.length < count) ids.push(await this.start(profile));
    return ids;
  }

  tick(milliseconds = 0): Promise<void> {
    this.passed += milliseconds;
    return this.queue.tick(ID, () => {
      this.#followSessions();
      return Promise.resolve();
    });
  }

  cancel(runId: string): Promise<void> {
    return this.turns.hold(ID, () => {
      const [run] = this.stored.database.all(sql`SELECT id FROM orchestrator_runs WHERE id = ${runId}`);
      if (run === undefined) return;
      const found = this.runs.getRun(runId);
      if (found.state !== 'completed' && found.state !== 'cancelled') {
        this.states.change(found, { state: 'cancelled', step_id: null, failure: found.failure });
      }
    });
  }

  statesOf(runIds: readonly string[]): OrchestratorRunState[] {
    return runIds.map((id) => this.runs.getRun(id).state);
  }

  shownHolds(): (readonly [string, string | null, Time | null])[] {
    return this.queue.queueHolds(ID).map(({ kind, provider, until }) => [kind, provider, until]);
  }

  step(runId: string): Session {
    const last = this.runs.stepSessions(runId).at(-1);
    if (last === undefined) throw new Error(`Run ${runId} has no session`);
    return last;
  }

  changeStep(runId: string, changes: Partial<Session>): void {
    this.sessions.updateSession(changeSession(this.step(runId), changes));
  }

  finish(...runIds: readonly string[]): void {
    for (const id of runIds) this.changeStep(id, { state: 'completed' });
  }

  pause(runId: string, resumeAt: Time, recovery: Partial<Recovery>): void {
    const fields = { state: 'paused_limit', paused_limit: { resume_at: resumeAt }, recovery: create(Recovery, recovery) } as const;
    this.changeStep(runId, fields);
  }

  goOn(...runIds: readonly string[]): void {
    for (const id of runIds) this.changeStep(id, { state: 'running', paused_limit: null, recovery: create(Recovery, {}) });
  }

  useUp(provider: string, resetsAt: Time): void {
    this.limits.push({
      provider,
      account_id: 'default',
      window_kind: '5h',
      remaining_pct: 0,
      resets_at: resetsAt,
      source: 'provider_telemetry',
      updated_at: NOW,
    });
  }

  addSecondNode(): void {
    const fields = { transport: 'local', capabilities_json: '["cpu"]', status: 'online', created_at: NOW };
    this.stored.database.run(sql`INSERT INTO nodes ${inserted({ id: SECOND_NODE, name: 'second', ...fields })}`);
  }

  #archive(sessionIds: readonly string[], endRun: () => undefined): void {
    this.sessions.transaction(() => {
      endRun();
      this.archived.push(...sessionIds);
      const open = sessionIds.map((id) => this.sessions.getSession(id)).filter(({ state }) => !TERMINAL_STATES.has(state));
      for (const session of open) this.sessions.updateSession(changeSession(session, { state: 'cancelled', paused_limit: null }));
    });
  }

  async #start(launched: Launched): Promise<Session> {
    const { session, options } = launched;
    if (!this.providers.has(session.provider)) throw new UnknownProviderError(session.provider);
    await this.computer.answer('serverDisk', () => undefined);
    if (this.computer.diskFull) throw new DiskFullError('disk full');
    this.sessions.transaction(() => {
      this.sessions.createSession(session);
      options.saveWith?.(session);
    });
    const prepared = changeSession(session, { state: 'provisioning' });
    this.sessions.updateSession(prepared);
    await this.computer.answer('start', () => undefined);
    const now = this.sessions.getSession(session.id);
    if (now.state === 'cancelled') return now;
    const problem = this.failNextStart;
    this.failNextStart = null;
    if (problem instanceof UnsavedFailedStartError) throw problem;
    const started = changeSession(prepared, problem === null ? { state: 'running' } : { state: 'failed', error_message: problem.message });
    this.sessions.updateSession(started);
    if (problem !== null) throw problem;
    this.launched.push(launched);
    this.containers.push(session.id);
    return started;
  }

  #followSessions(): void {
    const next = { completed: 'completed', failed: 'failed', paused_limit: 'paused_limit', running: 'running' } as const;
    for (const run of this.runs.listRunningRuns().filter(({ node_id }) => node_id === ID)) {
      const work = this.runs.stepSessions(run.id).at(-1)?.state;
      const state = work !== undefined && work in next ? next[work as keyof typeof next] : run.state;
      if (state !== run.state) this.states.change(run, { state, step_id: state === 'completed' ? null : run.current_step_id });
    }
  }
}

export async function fullWorld(): Promise<{ world: RunWorld; working: string[] }> {
  const world = new RunWorld();
  return { world, working: await world.startMany(3) };
}

export const repeated = <T>(value: T, times: number): T[] => Array.from({ length: times }, () => value);

export const notAllowed = (): never => {
  throw new ExecutorFailedError('not allowed');
};
