import { randomUUID } from 'node:crypto';
import type { AgentOrder, AgentStarts } from '../../app/agentStarts.ts';
import { guarded, type Spawn } from '../../app/background.ts';
import type { CheckLogs } from '../../app/runs.ts';
import type { ContainersInUse } from '../../app/sessions.ts';
import type { StartGate } from '../../app/starting.ts';
import { egressPolicy } from '../../core/egress.ts';
import type { Executor, Executors } from '../../core/executor.ts';
import type { Log } from '../../core/log.ts';
import { type AwakeClockPort, StartRefusedError } from '../../core/providers.ts';
import { later, type Time } from '../../core/time.ts';
import { LogEnd } from './logEnd.ts';
import { type Ending, NIGHTDOKK_CHECKS, type PendingCheck, verdict } from './models.ts';
import type { SqliteCheckRepository } from './repository.ts';

const MINUTE = 60_000;
const RETRY_AFTER_MS = 10 * MINUTE;
const STOP_AGAIN_AFTER_MS = 10_000;
const TIME_LIMIT_MS = 60 * MINUTE;

interface LocalCheckParts {
  readonly repository: SqliteCheckRepository;
  readonly executors: Executors;
  readonly nodeId: string;
  readonly image: string;
  readonly starts: Pick<StartGate, 'starting'>;
  readonly agentStarts: Pick<AgentStarts, 'start'>;
  readonly inUse: Pick<ContainersInUse, 'using'>;
  readonly logs: Pick<CheckLogs, 'write'>;
  readonly clock: AwakeClockPort;
  readonly spawn: Spawn;
  readonly log: Log;
  readonly timeLimitMs?: number;
}

interface Running {
  readonly pending: PendingCheck;
  readonly stop: () => Promise<void>;
  stopFrom: Time;
}

interface Finished extends Ending {
  readonly output: readonly string[];
}

const keyOf = ({ run, commit }: PendingCheck): string => `${run} ${commit}`;

const shownCode = (code: number | null): string => String(code ?? 'None');

function shownLength(milliseconds: number): string {
  const seconds = Math.round(milliseconds / 1000);
  const twoDigits = (number: number): string => String(number).padStart(2, '0');
  return `${String(Math.floor(seconds / 3600))}:${twoDigits(Math.floor(seconds / 60) % 60)}:${twoDigits(seconds % 60)}`;
}

export class LocalChecks {
  readonly #parts: LocalCheckParts;
  readonly #timeLimitMs: number;
  #isBusy = false;
  #running: Running | null = null;
  #retryAt = new Map<string, Time>();

  constructor(parts: LocalCheckParts) {
    this.#parts = parts;
    this.#timeLimitMs = parts.timeLimitMs ?? TIME_LIMIT_MS;
  }

  async tick(): Promise<void> {
    if (this.#isBusy) {
      await this.#stopUnneeded();
      return;
    }
    const pending = this.#next();
    if (pending === undefined) return;
    this.#isBusy = true;
    this.#parts.spawn(() => this.#check(pending), 'The local checks ended unexpectedly');
  }

  async #stopUnneeded(): Promise<void> {
    const running = this.#running;
    const now = this.#parts.clock.now();
    if (running === null || now < running.stopFrom || this.#isPending(running.pending)) return;
    running.stopFrom = later(now, STOP_AGAIN_AFTER_MS);
    await running.stop();
  }

  #next(): PendingCheck | undefined {
    const now = this.#parts.clock.now();
    const waiting = this.#parts.repository.pendingChecks();
    const keys = new Set(waiting.map(keyOf));
    this.#retryAt = new Map([...this.#retryAt].filter(([key]) => keys.has(key)));
    return waiting.find((pending) => (this.#retryAt.get(keyOf(pending)) ?? now) <= now);
  }

  #isPending(check: PendingCheck): boolean {
    return this.#parts.repository.pendingChecks().some((pending) => keyOf(pending) === keyOf(check));
  }

  async #check(pending: PendingCheck): Promise<void> {
    const { clock, log } = this.#parts;
    const failure = `The checks of commit ${pending.commit} in run ${pending.run} left no verdict`;
    try {
      const isDone = await guarded(log, () => this.#judge(pending), failure);
      if (!isDone) this.#retryAt.set(keyOf(pending), later(clock.now(), RETRY_AFTER_MS));
    } finally {
      this.#isBusy = false;
    }
  }

  async #judge(pending: PendingCheck): Promise<void> {
    const finished = await this.#run(pending);
    if (finished === null) return;
    const passed = verdict(finished);
    await this.#writeLog(pending, finished, passed);
    if (passed === null) throw new Error(`The checks stopped with exit code ${shownCode(finished.exitCode)}, so they have no verdict`);
    this.#parts.repository.recordVerdict(pending, passed);
  }

  async #run(pending: PendingCheck): Promise<Finished | null> {
    const { files, workspaces, projects } = this.#executor;
    const place = { kind: 'check', id: randomUUID() } as const;
    const project = { id: pending.project, folder: 'owner' } as const;
    await files.startCheck(place.id);
    try {
      await workspaces.cloneCommit({ project, commit: pending.commit, workspace: place });
      if (!this.#isPending(pending)) return null;
      await files.createCheckArtifacts(place.id);
      const { hosts } = egressPolicy([], null, await projects.manifestNames(project));
      const order = {
        owner: place,
        workspace: place,
        image: this.#parts.image,
        command: ['/bin/sh', '-c', NIGHTDOKK_CHECKS.script()],
        provider: null,
        hosts: [...hosts].sort(),
        needs_graphics: false,
      };
      return await this.#parts.inUse.using(place.id, () => this.#followNew(pending, order));
    } finally {
      await files.deleteCheck(place.id);
    }
  }

  async #followNew(pending: PendingCheck, order: AgentOrder): Promise<Finished | null> {
    const { starts, agentStarts } = this.#parts;
    const { containers } = this.#executor;
    const isWanted = (): boolean => this.#isPending(pending);
    try {
      const container = await starts.starting(() => agentStarts.start({ order, containers, isWanted, mayStart: isWanted }));
      return await this.#follow(pending, container);
    } catch (error) {
      if (error instanceof StartRefusedError) return null;
      throw error;
    }
  }

  async #follow(pending: PendingCheck, container: string): Promise<Finished> {
    const { containers } = this.#executor;
    let stops = Promise.resolve();
    const along = (work: Promise<void>): Promise<void> => (stops = Promise.all([stops, work]).then(() => undefined));
    const stop = (): Promise<void> => along(this.#stop(container));
    let isTimedOut = false;
    const stopAtLimit = async (): Promise<void> => {
      if (!(await this.#stillRuns(container))) return;
      isTimedOut = true;
      await this.#stop(container);
    };
    const endTimer = this.#afterAwake(this.#timeLimitMs, () => void along(stopAtLimit()));
    this.#running = { pending, stop, stopFrom: this.#parts.clock.now() };
    const log = new LogEnd();
    let exitCode: number | null;
    try {
      for await (const line of containers.readLines({ container, after: 0, follow: true, max_bytes: null })) log.add(line);
      exitCode = (await containers.inspect(container)).exit_code;
    } finally {
      endTimer();
      this.#running = null;
      await stops;
      await this.#stop(container);
      await containers.remove(container);
    }
    return { output: log.lines, exitCode, isTimedOut };
  }

  #afterAwake(milliseconds: number, work: () => void): () => void {
    const { clock } = this.#parts;
    const end = clock.awakeSeconds() * 1000 + milliseconds;
    let timer: NodeJS.Timeout;
    const look = (): void => {
      const left = end - clock.awakeSeconds() * 1000;
      if (left > 0) timer = setTimeout(look, left).unref();
      else work();
    };
    timer = setTimeout(look, milliseconds).unref();
    return () => clearTimeout(timer);
  }

  async #stillRuns(container: string): Promise<boolean> {
    let isRunning = true;
    const look = async (): Promise<void> => {
      isRunning = (await this.#executor.containers.inspect(container)).running;
    };
    await guarded(this.#parts.log, look, `Could not look at check container ${container}`);
    return isRunning;
  }

  async #stop(container: string): Promise<void> {
    await guarded(this.#parts.log, () => this.#executor.containers.stop(container), `Could not stop check container ${container}`);
  }

  async #writeLog({ run, commit }: PendingCheck, finished: Finished, passed: boolean | null): Promise<void> {
    const lines = [`Checks of commit ${commit}`, ...finished.output, this.#summaryOf(finished, passed)];
    await this.#parts.logs.write(run, commit, lines);
  }

  #summaryOf({ exitCode, isTimedOut }: Ending, passed: boolean | null): string {
    if (isTimedOut) return `The checks did not finish within ${shownLength(this.#timeLimitMs)}.`;
    if (passed === null) return `The checks stopped with exit code ${shownCode(exitCode)}, so no verdict.`;
    return passed ? 'The checks passed.' : 'A check failed.';
  }

  get #executor(): Executor {
    return this.#parts.executors.of(this.#parts.nodeId);
  }
}
