import { MoveFactsReader } from '../app/runMoveFacts.ts';
import { QueueGate } from '../app/queueGate.ts';
import { RunDecisions } from '../app/runDecisions.ts';
import { RunLaunches } from '../app/runLaunches.ts';
import { RunMoves } from '../app/runMoves.ts';
import { MAX_WORKING_RUNS, RunQueue } from '../app/runQueue.ts';
import { RunRemarks } from '../app/runRemarks.ts';
import { RunReturns } from '../app/runReturns.ts';
import { RunStates } from '../app/runStates.ts';
import type { SessionsForRuns } from '../app/sessions.ts';
import { DiskFullError } from '../core/errors.ts';
import type { Executor, Executors } from '../core/executor.ts';
import { Locks } from '../core/lock.ts';
import { create } from '../core/model.ts';
import type { OrchestratorRunState } from '../core/run.ts';
import { buildRuns, type Run } from '../core/runs.ts';
import type { Session } from '../core/session.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import { later, type Time } from '../core/time.ts';
import { LimitWindow } from '../core/usage.ts';
import { SqliteProjectRepository, SqliteSnapshotRepository } from '../database/catalog.ts';
import { SqliteOrchestratorRepository } from '../database/orchestrators.ts';
import { SqliteRunRepository } from '../database/runs.ts';
import { HOUR, LimitWorld } from './limitWorld.ts';
import { BASE } from './movingWorld.ts';
import { WORK } from './runWorld.ts';
import { ID } from './samples.ts';

type Question = 'isAvailable' | 'hasImage' | 'checkFreeSpace' | 'folderOf';

export class LineWorld extends LimitWorld {
  readonly began: Time = this.inner.world.now;
  readonly runs = new SqliteOrchestratorRepository(this.inner.world.database);
  readonly asked: Question[] = [];
  during: (question: Question) => unknown = () => undefined;
  isDiskFull = false;
  isImageMissing = false;
  working: readonly string[] = [];
  queued: readonly string[] = [];
  readonly #clock = this.inner.world.clock;
  readonly #node = {
    isAvailable: () => this.#answer('isAvailable', () => this.inner.world.podman.isAvailable),
    hasImage: () => this.#answer('hasImage', () => !this.isImageMissing),
    checkFreeSpace: () =>
      this.#answer('checkFreeSpace', () => {
        if (this.isDiskFull) throw new DiskFullError('disk full');
        return 1;
      }),
  };
  readonly #forRuns: SessionsForRuns = {
    starts: this.inner.service.starts,
    signIns: this.inner.service.signIns,
    start: (...given) => this.inner.service.start(...given),
    continueWork: (...given) => this.inner.service.continueWork(...given),
    archiveSteps: (...given) => this.inner.service.archiveSteps(...given),
    mayStillRun: ({ id }) => Promise.resolve(this.inner.world.podman.running(id).length > 0),
    fetchBranch: (id) => {
      const isOver = TERMINAL_STATES.has(this.inner.records.sessions.getSession(id).state);
      return Promise.resolve(isOver ? { kind: 'fetched', at: this.#clock.now(), head: BASE } : null);
    },
  };
  readonly #parts = this.#wired();
  readonly queue = this.#parts.queue;

  async open(queued: number): Promise<this> {
    this.working = await this.addMany(3);
    this.queued = await this.addMany(queued);
    return this;
  }

  async add(profile = WORK): Promise<string> {
    return (await this.queue.start(profile, { node_id: ID, project_id: ID, key: null, tags: [] })).id;
  }

  async addMany(count: number, profile = WORK): Promise<string[]> {
    const ids: string[] = [];
    while (ids.length < count) ids.push(await this.add(profile));
    return ids;
  }

  async cancelRuns(...runIds: readonly string[]): Promise<void> {
    for (const id of runIds) await this.#parts.decisions.cancel(id);
    await this.carryOut();
  }

  async carryOut(): Promise<void> {
    for (const job of this.inner.jobs.splice(0)) await this.outside(job);
  }

  tickQueue(): Promise<void> {
    return this.queue.tick(ID, () => this.#parts.moves.moveAll(ID));
  }

  async after(milliseconds: number): Promise<void> {
    this.pass(milliseconds);
    await this.scheduler.tick();
    await this.tickQueue();
  }

  step(runId: string): Session {
    const last = this.runs.stepSessions(runId).at(-1);
    if (last === undefined) throw new Error(`Run ${runId} has no session`);
    return last;
  }

  async print(runId: string, ...lines: string[]): Promise<void> {
    await this.outside(() => this.reads(this.step(runId), ...lines));
  }

  async printAll(runIds: readonly string[], ...lines: string[]): Promise<void> {
    for (const id of runIds) await this.print(id, ...lines);
  }

  async work(...runIds: readonly string[]): Promise<void> {
    for (const id of runIds) {
      const error = await this.outside(() => this.readsHalf(this.step(id), 'id', 'tool'));
      if (error === null || this.step(id).open_tool_calls === 0) throw new Error(`Run ${id} does not work`);
    }
  }

  statesOf(runIds: readonly string[]): OrchestratorRunState[] {
    return runIds.map((id) => this.runs.getRun(id).state);
  }

  get running(): string[] {
    return [...this.working, ...this.queued].filter((id) => this.runs.getRun(id).state === 'running');
  }

  get holds(): (readonly [string, string | null, Time | null])[] {
    return this.queue.queueHolds(ID).map(({ kind, provider, until }) => [kind, provider, until]);
  }

  get messages(): string[] {
    return this.queue.queueHolds(ID).map(({ message }) => message);
  }

  shown(runId: string): Run {
    const [run] = buildRuns(new SqliteRunRepository(this.inner.world.database).getRunRecords(runId));
    if (run === undefined) throw new Error(`Run ${runId} is not stored`);
    return run;
  }

  useUp(provider: string, hours: number): void {
    const window = { provider, account_id: 'default', window_kind: '5h', remaining_pct: 0, source: 'provider_telemetry' } as const;
    const resets_at = later(this.began, hours * HOUR);
    this.inner.reading.records.limits.upsertLimit(create(LimitWindow, { ...window, resets_at, updated_at: this.began }));
  }

  async #answer<T>(question: Question, value: () => T): Promise<T> {
    this.asked.push(question);
    await this.during(question);
    return value();
  }

  #wired() {
    const { runs } = this;
    const { database, log } = this.inner.world;
    const { sessions: sessionRecords } = this.inner.records;
    const projects = new SqliteProjectRepository(database);
    const executors: Executors = { of: () => ({ node: this.#node }) as unknown as Executor };
    const pullRequests = {
      facts: () => Promise.resolve(null),
      remarks: () => Promise.resolve([]),
      add: () => undefined,
      sentBack: () => undefined,
      stopMerge: () => undefined,
    };
    const common = { runs, sessions: this.#forRuns, pullRequests, clock: this.#clock, snapshots: new SqliteSnapshotRepository(database) };
    const states = new RunStates(common);
    const sources = { folderOf: () => this.#answer('folderOf', () => 'owner' as const) };
    const launches = new RunLaunches({ ...common, projects, sources, states });
    const turns = new Locks('other');
    const { starts, signIns } = this.#forRuns;
    const nodes = {
      isRecovered: () => true,
      isDown: () => !this.inner.world.podman.isAvailable,
      runsAtOnce: () => MAX_WORKING_RUNS,
      requireAvailable: () => Promise.resolve(),
    };
    const gate = new QueueGate({
      executors,
      serverDisk: this.inner.serverDisk,
      sessions: sessionRecords,
      limits: this.inner.reading.records.limits,
      signIns,
      clock: this.#clock,
      image: 'agent',
    });
    const queue = new RunQueue({ ...common, projects, executors, nodes, starts, turns, gate, states, launches });
    const remarks = new RunRemarks({ runs, pullRequests, checkLogs: { read: () => Promise.resolve(null) } });
    const moves = new RunMoves({
      ...common,
      executors,
      states,
      launches,
      signIns,
      log,
      facts: new MoveFactsReader({ ...common, localChecks: { isChecked: () => false } }),
      returns: new RunReturns({ ...common, launches, states, remarks }),
    });
    const decisions = new RunDecisions({ ...common, states, turns, starts, nodes, moves });
    return { queue, moves, decisions };
  }
}
