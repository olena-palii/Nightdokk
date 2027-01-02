import { LimitScheduler } from '../app/limitScheduler.ts';
import { SignIns } from '../app/signIns.ts';
import { NodeUnavailableError } from '../core/errors.ts';
import type { Executor, Executors } from '../core/executor.ts';
import { inNewContext } from '../core/lock.ts';
import type { ConnectionsPort } from '../core/providers.ts';
import type { ResumeProblem, Session } from '../core/session.ts';
import type { SessionState } from '../core/stateMachine.ts';
import { later, millisecondsBetween } from '../core/time.ts';
import { PretendConnections } from './pretendConnections.ts';
import { pretendProvider } from './pretendProvider.ts';
import { ID } from './samples.ts';
import { aNewSession, type ServiceWorld } from './serviceWorld.ts';
import { anotherSession } from './storedSession.ts';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;

const PROVIDERS = new Map([
  ['codex', pretendProvider],
  ['claude', pretendProvider],
]);

export class LimitWorld {
  readonly inner: ServiceWorld;
  readonly connections = new PretendConnections();
  #watch: ConnectionsPort = this.connections;
  readonly broken = new Set<string>();
  readonly refused: string[] = [];
  readonly marks = new Map<string, string>();
  markError: Error | null = null;
  answers: () => boolean;
  duringLook: () => unknown = () => undefined;
  duringMark: () => unknown = () => undefined;
  signIns!: SignIns;
  scheduler!: LimitScheduler;

  constructor(inner = aNewSession({ maxBytes: 10_000, maxEvents: 1000 })) {
    this.inner = inner;
    inner.world.database.runScript('PRAGMA synchronous = OFF');
    this.answers = () => inner.world.podman.isAvailable;
    this.watchWith(this.connections);
    this.build();
  }

  watchWith(connections: ConnectionsPort): void {
    const { inner } = this;
    inner.connections.checkNow.mockImplementation((name: string) => connections.checkNow(name));
    inner.connections.holds.mockImplementation((name: string) => connections.holds(name));
    inner.world.connections.noteStart.mockImplementation((name: string) => connections.noteStart(name));
    this.#watch = connections;
  }

  restart(): void {
    this.inner.restart();
    this.inner.reading.jobs.length = 0;
    this.build();
  }

  build(): void {
    const { inner } = this;
    const { reading, world, records } = inner;
    const { clock, log } = world;
    const executors = this.#executors();
    this.signIns = new SignIns({ repository: reading.records.signIns, executors, providers: PROVIDERS, clock, log });
    inner.signIns.readMark.mockImplementation(async (session: Session) => {
      if (this.broken.has(session.id)) {
        this.refused.push(session.id);
        throw new Error('no such image');
      }
      await this.signIns.readMark(session);
    });
    inner.signIns.noteStart.mockImplementation((session: Session, options: { isHeld: boolean }) =>
      this.signIns.noteStart(session, options),
    );
    inner.signIns.mayStart.mockImplementation((...asked) => this.signIns.mayStart(...asked));
    inner.signIns.queueHold.mockImplementation((...asked) => this.signIns.queueHold(...asked));
    this.scheduler = new LimitScheduler({
      nodeId: ID,
      sessions: records.sessions,
      limits: reading.records.limits,
      executors,
      nodes: { requireAvailable: () => (this.answers() ? Promise.resolve() : Promise.reject(new NodeUnavailableError())) },
      connections: {
        checkNow: (name) => this.#watch.checkNow(name),
        holds: (name) => this.#watch.holds(name),
        brokeSince: (name, moment) => this.#watch.brokeSince(name, moment),
      },
      signIns: this.signIns,
      service: inner.service,
      holds: reading.holds,
      stops: world.stops,
      readers: reading.readers,
      failedStarts: world.launches.failedStarts,
      clock,
      log,
    });
  }

  #executors(): Executors {
    const node: Partial<Executor['node']> = {
      isAvailable: async () => {
        await this.duringLook();
        return this.inner.world.podman.isAvailable;
      },
      signInMark: async (provider) => {
        if (this.markError !== null) throw this.markError;
        const mark = this.marks.get(provider) ?? null;
        await this.duringMark();
        return mark;
      },
    };
    return { of: () => ({ node }) as Executor };
  }

  get session(): Session {
    return this.inner.session;
  }

  get problem(): ResumeProblem['kind'] | null {
    return this.session.recovery.problem?.kind ?? null;
  }

  get launched(): number {
    return this.inner.world.podman.starts.size;
  }

  get errors(): string[] {
    return this.inner.world.log.error.mock.calls.map(([message]) => String(message));
  }

  stateOf(session: Session): SessionState {
    return this.stored(session).state;
  }

  stored({ id }: Session): Session {
    return this.inner.records.sessions.getSession(id);
  }

  start(session = this.inner.world.session): Promise<Session> {
    return this.inner.service.start(session, 'hello', { source: { kind: 'source_ref' } });
  }

  another(number: number, fields: Partial<Session> = {}): Session {
    return anotherSession(number, { state: 'queued', ...fields });
  }

  async reads(session: Session, ...lines: string[]): Promise<Session> {
    const { reading } = this.inner;
    reading.lines = lines.map((line) => `${line}\n`);
    await reading.output.read(session.id, this.stored(session).container_id ?? '');
    return this.stored(session);
  }

  read(...lines: string[]): Promise<Session> {
    return this.reads(this.session, ...lines);
  }

  readHalf(...lines: string[]): Promise<Error | null> {
    return this.readsHalf(this.session, ...lines);
  }

  async readsHalf(session: Session, ...lines: string[]): Promise<Error | null> {
    const { reading } = this.inner;
    reading.isCutOff = true;
    try {
      await this.reads(session, ...lines);
      return null;
    } catch (error) {
      return error as Error;
    } finally {
      reading.isCutOff = false;
    }
  }

  async startAndRead(...lines: string[]): Promise<Session> {
    await this.start();
    return this.read('id', ...lines);
  }

  async lose(): Promise<Session> {
    await this.start();
    this.connections.isDown = true;
    return this.read('id', 'tool', 'tool done', 'lost');
  }

  pass(milliseconds: number): void {
    const { world } = this.inner;
    world.now = later(world.now, milliseconds);
  }

  async tickAfter(milliseconds: number, options?: { isDown: boolean }): Promise<SessionState> {
    this.pass(milliseconds);
    await this.scheduler.tick(options);
    return this.session.state;
  }

  async tickFor(milliseconds: number, step = 30 * SECOND): Promise<SessionState> {
    for (let passed = 0; passed < milliseconds; passed += step) await this.tickAfter(step);
    return this.session.state;
  }

  waitForResume(session = this.session): number {
    const resumeAt = this.stored(session).paused_limit?.resume_at;
    if (resumeAt === undefined) throw new Error('The session is not paused');
    const delay = millisecondsBetween(this.inner.world.now, resumeAt);
    this.pass(delay);
    return delay;
  }

  async runReaders(...lines: string[]): Promise<SessionState> {
    const { reading } = this.inner;
    reading.lines = lines.map((line) => `${line}\n`);
    await reading.runJobs();
    return this.session.state;
  }

  outside<T>(work: () => T): T {
    return inNewContext(work);
  }
}
