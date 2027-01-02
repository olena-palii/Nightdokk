import { setTimeout } from 'node:timers/promises';
import { NodeUnavailableError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import type { SessionRepositoryPort } from '../core/repositories.ts';
import { isFinishing, type Session } from '../core/session.ts';
import { millisecondsBetween, type Time } from '../core/time.ts';
import { guarded, type Spawn } from './background.ts';
import { isRead, type OutputReader } from './outputReader.ts';
import type { SessionHolds } from './sessionHolds.ts';
import type { SessionStops } from './sessionStops.ts';
import { whileRunning } from './stops.ts';

const READ_AGAIN_MS = [1_000, 5_000, 15_000, 30_000, 60_000] as const;
const [, , , , LONGEST_WAIT_MS] = READ_AGAIN_MS;
const READ_WELL_MS = 60_000;

interface ReadersParts {
  readonly sessions: SessionRepositoryPort;
  readonly executors: Executors;
  readonly clock: ClockPort;
  readonly spawn: Spawn;
  readonly output: OutputReader;
  readonly holds: Pick<SessionHolds, 'holdForProblem'>;
  readonly stops: Pick<SessionStops, 'end'>;
  readonly log: Log;
  readonly wait?: (milliseconds: number) => Promise<unknown>;
}

interface Followed {
  readonly id: string;
  readonly container: string;
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

const waitWithoutHoldingTheProcess = (milliseconds: number): Promise<unknown> => setTimeout(milliseconds, undefined, { ref: false });

export class LogReaders {
  readonly #parts: ReadersParts;
  readonly #wait: (milliseconds: number) => Promise<unknown>;
  readonly #started = new Map<string, Time>();

  constructor(parts: ReadersParts) {
    this.#parts = parts;
    this.#wait = parts.wait ?? waitWithoutHoldingTheProcess;
  }

  start(sessionId: string, container: string): void {
    if (this.#started.has(container)) return;
    this.#started.set(container, this.#parts.clock.now());
    this.#parts.spawn(() => this.#run({ id: sessionId, container }), `The log reader of session ${sessionId} ended unexpectedly`);
  }

  async startMissing(onNode?: string): Promise<void> {
    const { sessions, output, log } = this.#parts;
    const running = new Map<string, Session>();
    for (const session of sessions.listSessions({ state: 'running' })) {
      if (session.container_id !== null && !isFinishing(session)) running.set(session.container_id, session);
    }
    const containers = new Set(running.keys());
    for (const container of this.#started.keys()) if (!containers.has(container)) this.#started.delete(container);
    output.forgetAllBut(containers);
    const missing = Map.groupBy(running.values(), ({ node_id }) => node_id);
    const startOn = ([node, found]: [string, Session[]]): Promise<boolean> =>
      guarded(log, () => this.#startOn(node, found), `The log readers of node ${node} could not start`);
    await Promise.all([...missing].filter(([node]) => onNode === undefined || node === onNode).map(startOn));
  }

  async #startOn(nodeId: string, sessions: readonly Session[]): Promise<void> {
    const { node } = this.#parts.executors.of(nodeId);
    for (const { id, container_id } of sessions) {
      if (container_id === null || this.#started.has(container_id)) continue;
      if (!(await node.isAvailable())) return;
      this.start(id, container_id);
    }
  }

  quietFrom({ container_id }: Session, checkedFrom: Time): Time {
    const started = this.#started.get(container_id ?? '') ?? this.#parts.clock.now();
    return started > checkedFrom ? started : checkedFrom;
  }

  async #run(followed: Followed): Promise<void> {
    try {
      await this.follow(followed);
    } catch (error) {
      this.#started.delete(followed.container);
      throw error;
    }
  }

  async follow(followed: Followed): Promise<void> {
    const { clock } = this.#parts;
    let [failures, reached] = [0, 0];
    for (;;) {
      const started = clock.now();
      const error = await this.#read(followed);
      if (error === null) return;
      const offset = await this.#offsetToContinue(followed, error, reached);
      if (offset === null) return;
      if (offset > reached || millisecondsBetween(started, clock.now()) >= READ_WELL_MS) failures = 0;
      reached = offset;
      if (failures === READ_AGAIN_MS.length && (await this.#gaveUp(followed, error))) return;
      await this.#wait(READ_AGAIN_MS[failures] ?? LONGEST_WAIT_MS);
      failures = Math.min(failures + 1, READ_AGAIN_MS.length);
    }
  }

  async #read({ id, container }: Followed): Promise<Error | null> {
    const { executors, output, log } = this.#parts;
    try {
      const session = this.#stored(id);
      if (!isRead(session, container)) return null;
      if (output.hasEnded(container) && !(await executors.of(session.node_id).node.isAvailable())) return new NodeUnavailableError();
      await output.read(id, container);
    } catch (error) {
      log.error(`Session log reader failed for ${id}`, error);
      return asError(error);
    }
    return null;
  }

  async #offsetToContinue({ id, container }: Followed, error: Error, reached: number): Promise<number | null> {
    const { output, holds, log } = this.#parts;
    try {
      const session = this.#stored(id);
      if (!isRead(session, container)) return null;
      if (!output.readsOnAfterAnOutage(session)) await holds.holdForProblem(session, error);
      else if (await this.#isNodeDown(session, error)) {
        this.#started.delete(container);
        return null;
      }
      const current = this.#stored(id);
      return isRead(current, container) ? current.stream_line_offset : null;
    } catch (failure) {
      log.error(`The failed log reader of ${id} could not be recorded`, failure);
      return reached;
    }
  }

  async #isNodeDown({ node_id }: Session, error: Error): Promise<boolean> {
    return error instanceof NodeUnavailableError || !(await this.#parts.executors.of(node_id).node.isAvailable());
  }

  async #gaveUp({ id, container }: Followed, error: Error): Promise<boolean> {
    const { stops, log } = this.#parts;
    try {
      const isSame = whileRunning((session) => session.container_id === container);
      await stops.end(id, `The session log cannot be read: ${error.message}`, isSame);
      return !isRead(this.#stored(id), container);
    } catch (failure) {
      log.error(`Session ${id} could not be stopped`, failure);
      return false;
    }
  }

  #stored(sessionId: string): Session {
    return this.#parts.sessions.getSession(sessionId);
  }
}
