import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { guarded } from '../app/background.ts';
import { LogReaders } from '../app/logReaders.ts';
import { NodeLoop } from '../app/nodeLoop.ts';
import { OutputEvents } from '../app/outputEvents.ts';
import { type OpenLog, OutputLimits } from '../app/outputLimits.ts';
import { OutputReader } from '../app/outputReader.ts';
import { SessionHolds } from '../app/sessionHolds.ts';
import { ExecutorFailedError, NodeUnavailableError, NotFoundError } from '../core/errors.ts';
import { type ContainerInfo, type Executor, type Executors, type LogRequest, NoSuchContainerError } from '../core/executor.ts';
import type { Providers } from '../core/providers.ts';
import { isClosing, type Session } from '../core/session.ts';
import type { SessionState } from '../core/stateMachine.ts';
import { later } from '../core/time.ts';
import { Database } from '../database/database.ts';
import { sql } from '../database/sql.ts';
import { LimitWorld } from './limitWorld.ts';
import type { Outcome } from './orders.ts';
import { pretendProvider } from './pretendProvider.ts';
import { RecoveryWorld } from './recoveryWorld.ts';
import { ID } from './samples.ts';
import { ServiceWorld } from './serviceWorld.ts';
import { SessionWorld } from './sessionWorld.ts';
import { anotherSession, storedSession, temporaryFolder } from './storedSession.ts';
import type { Turns } from './turns.ts';

export interface Output {
  readonly lines: readonly string[];
  readonly exitCode: number;
}

export const FINISHED: Output = { lines: ['id', 'done'], exitCode: 0 };

const NOT_STARTED: ReadonlySet<Outcome> = new Set<Outcome>(['refused', 'gone']);
const ANSWERS_LATER = /^(create|start|list|stop|discard)/;
const NOTHING: Output = { lines: [], exitCode: 0 };
const NO_LOGS = { foldersWithLog: () => Promise.resolve([]), compressLeftOver: () => undefined };

let template: Uint8Array | null = null;

function emptyDatabase(): Uint8Array {
  const { database } = storedSession();
  const file = path.join(temporaryFolder(), 'empty.db');
  database.run(sql`VACUUM INTO ${file}`);
  new Database(file).close();
  return readFileSync(file);
}

export function emptyDatabases(): () => Database {
  template ??= emptyDatabase();
  const content = template;
  const file = path.join(temporaryFolder(), 'copy.db');
  return () => {
    writeFileSync(file, content);
    const database = new Database(file);
    database.runScript('PRAGMA synchronous = OFF');
    return database;
  };
}

function savedLog(text: string[]): OpenLog {
  const sizeOf = (lines: readonly string[]): number => lines.join('').length;
  return {
    open: () => Promise.resolve(),
    size: () => Promise.resolve(sizeOf(text)),
    growsBy: (raw) => Promise.resolve(raw.length),
    save: (raw) => {
      text.push(Buffer.from(raw).toString());
      return Promise.resolve(sizeOf(text.slice(0, -1)));
    },
  };
}

export class RulesWorld {
  readonly turns: Turns;
  readonly limits: LimitWorld;
  readonly inner: ServiceWorld;
  readonly outputs: Output[] = [];
  recovery!: RecoveryWorld;
  answersLeft = Infinity;
  wasStartedTooLate = false;
  #loop!: NodeLoop;
  readonly #database: Database;
  readonly #outputs = new Map<string, Output>();
  readonly #printed = new Map<string, number>();
  readonly #log: string[] = [];
  readonly #logsToRead: (() => Promise<void>)[] = [];

  constructor(database: Database, turns: Turns) {
    this.turns = turns;
    this.#database = database;
    this.inner = new ServiceWorld(new SessionWorld(database, anotherSession(2, { state: 'queued' })), { folder: '/nowhere' });
    this.limits = new LimitWorld(this.inner);
    this.limits.answers = () => this.#answers();
    this.#countTransactions();
    this.#letOtherCallsFail();
    const { podman } = this;
    podman.isThere = () => this.#answers();
    podman.pause = (label) => this.#callPodman(label.replace(/ c\d+$/, ''), label);
    const call = podman.call.bind(podman);
    podman.call = async (label, work) => {
      const answer = await call(label, work);
      if (ANSWERS_LATER.test(label)) await turns.pause(`${label} answers`);
      return answer;
    };
    this.inner.reading.build = () => this.#buildReading();
    this.startNightdokk();
  }

  startNightdokk(): void {
    this.#logsToRead.length = 0;
    this.limits.restart();
    this.recovery = new RecoveryWorld(this.inner, NO_LOGS);
    this.#loop = this.#buildLoop();
  }

  get podman() {
    return this.inner.world.podman;
  }

  get id(): string {
    return this.inner.world.session.id;
  }

  get session(): Session | null {
    try {
      return this.inner.session;
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  }

  get state(): SessionState | null {
    return this.session?.state ?? null;
  }

  get running(): string[] {
    return this.podman.running(this.id);
  }

  get kept(): string[] {
    return [...this.podman.all.keys()];
  }

  get launched(): number {
    return this.#outputs.size;
  }

  get printed(): string[] {
    return [...this.#outputs].flatMap(([container, { lines }]) => lines.slice(0, this.#printed.get(container) ?? 0));
  }

  saved(kind: 'cancel' | 'archive'): string[] {
    return this.#database
      .all(sql`SELECT state FROM session_actions WHERE session_id = ${this.id} AND kind = ${kind}`)
      .map(({ state }) => String(state));
  }

  get isEndWaiting(): boolean {
    return (
      this.#database.get(
        sql`SELECT 1 FROM session_actions WHERE session_id = ${this.id} AND ending_json IS NOT NULL AND state = 'waiting'`,
      ) !== undefined
    );
  }

  get questions(): number {
    return this.session === null ? 0 : this.inner.world.eventKinds().filter((kind) => kind === 'input_requested').length;
  }

  get wasPausedForALimit(): boolean {
    const changes = this.inner.records.events.listEvents(this.id, { kind: 'state_changed' });
    const wasPaused = changes.some(({ payload_json }) => (JSON.parse(payload_json) as { state: string }).state === 'paused_limit');
    return wasPaused && this.inner.reading.records.limits.listLimits().some(({ source }) => source === 'rate_limit_signal');
  }

  pass(milliseconds: number): void {
    const { world } = this.inner;
    world.now = later(world.now, milliseconds);
  }

  finishFollowedAgents(): void {
    const { session } = this;
    for (const container of this.running) {
      const isFollowedAgain = session?.state === 'provisioning' || session?.container_id === container;
      if (!isFollowedAgain) continue;
      const { lines, exitCode } = this.#outputs.get(container) ?? NOTHING;
      this.#printed.set(container, lines.length);
      this.podman.set(container, { running: false, exit_code: exitCode });
    }
  }

  keepLogsToRead(): void {
    this.#logsToRead.push(...this.inner.reading.jobs.splice(0));
  }

  async runJobs(): Promise<void> {
    const { jobs, reading } = this.inner;
    for (;;) {
      if (jobs.length > 0) await this.inner.runJobs();
      const read = this.#logsToRead.shift() ?? reading.jobs.shift();
      if (read !== undefined) await this.#loggingErrors(read);
      else if (jobs.length === 0) return;
    }
  }

  addJobs(): void {
    const { jobs, reading } = this.inner;
    for (const job of jobs.splice(0)) this.turns.add('carry out an action', job, { isNext: true });
    for (const job of reading.jobs.splice(0)) this.turns.add('reader', () => this.#loggingErrors(job));
  }

  async workInBackground(): Promise<void> {
    await this.#loop.runDue(new AbortController().signal);
  }

  #buildLoop(): NodeLoop {
    const { watch, fetches } = this.recovery;
    const { world, waitingActions } = this.inner;
    return new NodeLoop({
      nodeId: ID,
      nodes: watch,
      scheduler: this.limits.scheduler,
      retention: { run: () => Promise.resolve({ isComplete: true }) },
      fetches,
      moveRuns: () => Promise.resolve(),
      localChecks: { tick: () => Promise.resolve() },
      waitingActions,
      cleanup: world.cleanup,
      clock: world.clock,
      log: world.log,
    });
  }

  async #loggingErrors(work: () => void | Promise<void>): Promise<void> {
    await guarded(this.inner.world.log, work, 'Failed');
  }

  #letOtherCallsFail(): void {
    const { turns } = this;
    const { serverDisk, computer } = this.inner;
    this.limits.duringMark = () => turns.pause('the mark of the sign-in answers');
    serverDisk.checkFreeSpace.mockImplementation(async () => {
      if ((await turns.call('disk of the server')) !== 'works') throw new NodeUnavailableError();
    });
    Object.defineProperty(computer, 'isFull', { get: () => turns.outcomeOf('disk of the node') !== 'works' });
    this.podman.onNetworks = () => {
      if (turns.outcomeOf('networks') !== 'works') throw new ExecutorFailedError('networks failed');
    };
  }

  #answers(): boolean {
    return this.#isPodmanThere() && this.turns.outcomeOf('ask podman') === 'works';
  }

  #isPodmanThere(): boolean {
    this.answersLeft -= 1;
    return this.answersLeft >= 0;
  }

  async #callPodman(call: string, label: string) {
    if (call === 'start' && this.session !== null) this.wasStartedTooLate ||= isClosing(this.session);
    const outcome = await this.turns.call(call);
    if (!this.#isPodmanThere()) return 'gone';
    if (call === 'start' && !NOT_STARTED.has(outcome)) {
      this.#outputs.set(label.slice('start '.length), this.outputs.shift() ?? FINISHED);
    }
    return outcome;
  }

  #countTransactions(): void {
    const { turns } = this;
    const database = this.#database;
    const transaction = database.transaction.bind(database);
    let isInside = false;
    database.transaction = (work) => {
      if (isInside) return transaction(work);
      turns.write('write');
      isInside = true;
      try {
        return transaction(((): unknown => {
          const result: unknown = work();
          turns.write('commit');
          return result;
        }) as typeof work);
      } finally {
        isInside = false;
      }
    };
  }

  #buildReading(): void {
    const { reading, world } = this.inner;
    const { records, jobs } = reading;
    const { clock, log, states, stops, logTurns } = world;
    const parts = { sessions: records.sessions, executors: this.#executors(), clock, states, stops, log };
    reading.holds = new SessionHolds(parts);
    reading.output = new OutputReader({
      ...parts,
      providers: { get: () => pretendProvider } as unknown as Providers,
      logTurns,
      savedLog: () => savedLog(this.#log),
      events: new OutputEvents(records, states, clock),
      limits: new OutputLimits(records.events, { maxEvents: 30, maxBytes: 128 }),
    });
    const spawn = (work: () => Promise<void>): void => void jobs.push(work);
    const wait = (): Promise<unknown> => this.turns.call('wait to read again');
    reading.readers = new LogReaders({ ...parts, output: reading.output, holds: reading.holds, spawn, wait });
  }

  #executors(): Executors {
    const { podman } = this;
    const { containers, node } = podman.executors().of(ID);
    const reading: Partial<Executor['containers']> = {
      inspect: (id) => podman.call('inspect', () => this.#found(id)),
      readLines: (request) => this.#readLines(request),
    };
    return { of: () => ({ node, containers: { ...containers, ...reading } }) as Executor };
  }

  #found(id: string): ContainerInfo {
    const container = this.podman.all.get(id);
    if (container === undefined) throw new NoSuchContainerError(id);
    return container;
  }

  async *#readLines(request: LogRequest): AsyncGenerator<string> {
    try {
      yield* this.#readAgent(request);
    } catch (error) {
      yield 'Error: x\n';
      throw error;
    }
  }

  async *#readAgent({ container, after }: LogRequest): AsyncGenerator<string> {
    const { podman } = this;
    const look = (): Promise<boolean> => podman.call('read a line', () => this.#found(container).running);
    const output = this.#outputs.get(container) ?? NOTHING;
    for (const [index, line] of output.lines.entries()) {
      const isRunning = await look();
      if (index >= (this.#printed.get(container) ?? 0)) {
        if (!isRunning) return;
        this.#printed.set(container, index + 1);
      }
      if (index < after) continue;
      await this.turns.pause('a line arrives');
      yield `${line}\n`;
    }
    if ((await look()) || output === NOTHING) podman.set(container, { running: false, exit_code: output.exitCode });
  }
}
