import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { LogReaders } from '../app/logReaders.ts';
import { OutputEvents } from '../app/outputEvents.ts';
import { type OpenLog, OutputLimits } from '../app/outputLimits.ts';
import { OutputReader } from '../app/outputReader.ts';
import { SavedLog } from '../app/savedLog.ts';
import { SessionHolds } from '../app/sessionHolds.ts';
import type { Executors, LogRequest } from '../core/executor.ts';
import { ExecutorFailedError, NodeUnavailableError } from '../core/errors.ts';
import type { Locks } from '../core/lock.ts';
import type { ProviderPort } from '../core/providers.ts';
import { changeSession, type Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import { SqliteSignInRepository } from '../database/signIns.ts';
import { SqliteLimitRepository, SqliteTokenUsageRepository } from '../database/usage.ts';
import { pretendProvider } from './pretendProvider.ts';
import { aWorld, type SessionWorld } from './sessionWorld.ts';
import { temporaryFolder } from './storedSession.ts';

const CAPACITY = 3;
const MOST_WAITS = 10_000;

export interface ReadingOptions {
  readonly world?: SessionWorld;
  readonly folder?: string;
  readonly savedLog?: (sessionId: string) => OpenLog;
  readonly maxEvents?: number;
  readonly maxBytes?: number;
}

export class ReadingWorld {
  readonly world: SessionWorld;
  readonly records;
  readonly requests: LogRequest[] = [];
  readonly waits: number[] = [];
  readonly jobs: (() => Promise<void>)[] = [];
  readonly folder: string;
  lines: string[] = [];
  isCutOff = false;
  linesRead = 0;
  unknownNode: string | null = null;
  exitCode: number | null = 0;
  provider: ProviderPort = pretendProvider;
  onWait: (milliseconds: number) => void | Promise<void> = () => undefined;
  duringInspect: () => unknown = () => undefined;
  output!: OutputReader;
  holds!: SessionHolds;
  readers!: LogReaders;
  readonly #options: ReadingOptions;

  constructor(options: ReadingOptions = {}) {
    this.#options = options;
    this.world = options.world ?? aWorld('running');
    this.folder = options.folder ?? temporaryFolder();
    const { database, records } = this.world;
    this.records = {
      ...records,
      usage: new SqliteTokenUsageRepository(database),
      limits: new SqliteLimitRepository(database),
      signIns: new SqliteSignInRepository(database, CAPACITY),
    };
    this.build();
  }

  restart(): void {
    this.world.restart();
    this.build();
  }

  build(): void {
    const { records, folder, world } = this;
    const { clock, log, states, stops } = world;
    const { maxEvents = 30, maxBytes = 64 } = this.#options;
    const executors = this.#executors();
    const parts = { sessions: records.sessions, executors, clock, states, stops, log };
    this.holds = new SessionHolds(parts);
    this.output = new OutputReader({
      ...parts,
      providers: { get: () => this.provider } as unknown as ReadonlyMap<string, ProviderPort>,
      logTurns: world.logTurns,
      savedLog: this.#options.savedLog ?? ((id) => new SavedLog(path.join(folder, 'logs', id))),
      events: new OutputEvents(records, states, clock),
      limits: new OutputLimits(records.events, { maxEvents, maxBytes }),
    });
    const wait = async (milliseconds: number): Promise<void> => {
      this.waits.push(milliseconds / 1000);
      if (this.waits.length > MOST_WAITS) throw new Error('The reader tries again without end');
      await this.onWait(milliseconds);
    };
    const spawn = (work: () => Promise<void>): void => void this.jobs.push(work);
    this.readers = new LogReaders({ ...parts, output: this.output, holds: this.holds, spawn, wait });
  }

  get logTurns(): Locks {
    return this.world.logTurns;
  }

  get session(): Session {
    return this.world.stored();
  }

  get container(): string {
    return this.session.container_id ?? '';
  }

  async read(...lines: string[]): Promise<Session> {
    this.lines = lines.map((line) => `${line}\n`);
    await this.output.read(this.session.id, this.container);
    return this.session;
  }

  follow(container = this.container): Promise<void> {
    return this.readers.follow({ id: this.session.id, container });
  }

  async runJobs(): Promise<void> {
    for (const job of this.jobs.splice(0)) await job();
  }

  savedText(): string {
    const file = path.join(this.folder, 'logs', this.session.id, 'stream.jsonl');
    return existsSync(file) ? readFileSync(file, 'utf-8') : '';
  }

  goOn(fields: Partial<Session> = {}): void {
    const { podman, states } = this.world;
    const container_id = podman.add(this.session.id, { running: true, started: true });
    const recovery = { ...this.session.recovery, failed_resumes: 0, problem: null };
    states.move(changeSession(this.session, { container_id, recovery, stream_line_offset: 0, ...fields }), 'running');
  }

  pass(milliseconds: number): void {
    this.world.now = later(this.world.now, milliseconds);
  }

  #executors(): Executors {
    const { podman } = this.world;
    const executors = podman.executors();
    return {
      of: (node) => {
        if (node === this.unknownNode) throw new NodeUnavailableError();
        const { containers, ...others } = executors.of(node);
        const inspect = async (id: string) => {
          const found = podman.all.get(id);
          if (!podman.isAvailable || found === undefined) throw new NodeUnavailableError();
          await this.duringInspect();
          return { ...found, exit_code: this.exitCode };
        };
        return { ...others, containers: { ...containers, inspect, readLines: (request) => this.#readLines(request) } };
      },
    };
  }

  async *#readLines(request: LogRequest): AsyncGenerator<string> {
    this.requests.push(request);
    const { podman } = this.world;
    if (!podman.isAvailable) throw new NodeUnavailableError();
    for (const line of this.lines.slice(request.after)) {
      if ((await podman.pause('read a line', () => undefined)) !== 'works') throw new ExecutorFailedError('the reading broke off');
      this.linesRead += 1;
      yield line;
    }
    if (this.isCutOff) throw new ExecutorFailedError('log connection interrupted');
    const found = podman.all.get(request.container);
    if (found?.running) podman.all.set(request.container, { ...found, running: false, exit_code: this.exitCode });
  }
}
