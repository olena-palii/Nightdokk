import { distinctBy } from '../core/distinct.ts';
import { DiskFullError, ExpectedError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import { create } from '../core/model.ts';
import type { ClockPort } from '../core/providers.ts';
import { limitHold } from '../core/queueHolds.ts';
import type { LimitRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import { QueueHold } from '../core/starts.ts';
import type { ServerDisk, SignInQuestions } from './sessions.ts';

interface GateParts {
  readonly executors: Executors;
  readonly serverDisk: ServerDisk;
  readonly sessions: Pick<SessionRepositoryPort, 'listRunningSessions' | 'listResumableSessions'>;
  readonly limits: Pick<LimitRepositoryPort, 'listLimits'>;
  readonly signIns: SignInQuestions;
  readonly clock: ClockPort;
  readonly image: string;
}

export interface ShownHolds {
  readonly holds: readonly QueueHold[];
  readonly runs: ReadonlyMap<string, QueueHold>;
}

interface Asked {
  readonly provider: string;
  readonly session_id: string | null;
  readonly run_id: string | null;
}

async function diskHold(check: () => Promise<unknown>): Promise<QueueHold | null> {
  try {
    await check();
    return null;
  } catch (error) {
    if (error instanceof DiskFullError) return create(QueueHold, { kind: 'disk_full', message: error.message });
    if (!(error instanceof ExpectedError)) throw error;
    return create(QueueHold, { kind: 'disk_unchecked', message: `The free disk space could not be checked: ${error.message}` });
  }
}

export class QueueGate {
  readonly #parts: GateParts;

  constructor(parts: GateParts) {
    this.#parts = parts;
  }

  get signIns(): SignInQuestions {
    return this.#parts.signIns;
  }

  limitsNow(): (provider: string) => QueueHold | null {
    const { sessions, limits, clock } = this.#parts;
    const waiting = [...sessions.listRunningSessions(), ...sessions.listResumableSessions()];
    const windows = limits.listLimits();
    const now = clock.now();
    return (provider) => limitHold(provider, windows, waiting, now);
  }

  async computerHolds(nodeId: string): Promise<QueueHold[]> {
    const { node } = this.#parts.executors.of(nodeId);
    const onNode = await diskHold(() => node.checkFreeSpace());
    const onServer = await diskHold(() => this.#parts.serverDisk.checkFreeSpace());
    const onDisk = [onNode, onServer].filter((hold) => hold !== null);
    const image = this.#imageHold(await this.#hasImage(nodeId));
    return [...distinctBy(onDisk, ({ kind }) => [kind]), ...(image === null ? [] : [image])];
  }

  async #hasImage(nodeId: string): Promise<boolean | null> {
    try {
      return await this.#parts.executors.of(nodeId).node.hasImage(this.#parts.image);
    } catch (error) {
      if (error instanceof ExpectedError) return null;
      throw error;
    }
  }

  #imageHold(hasImage: boolean | null): QueueHold | null {
    const { image } = this.#parts;
    if (hasImage === null) {
      return create(QueueHold, { kind: 'image_unchecked', message: `Podman could not check whether the session image ${image} exists` });
    }
    if (hasImage) return null;
    return create(QueueHold, { kind: 'image_missing', message: `The session image ${image} is missing. Build it: npm run image:build` });
  }
}

export class QueueRound {
  readonly #gate: QueueGate;
  readonly #nodeId: string;
  readonly #limitOf: (provider: string) => QueueHold | null;
  readonly #holds: QueueHold[] = [];
  readonly #heldRuns = new Map<string, QueueHold>();
  readonly #signedOut = new Map<string, QueueHold>();
  #computer: readonly QueueHold[] | null = null;

  constructor(gate: QueueGate, nodeId: string) {
    this.#gate = gate;
    this.#nodeId = nodeId;
    this.#limitOf = gate.limitsNow();
  }

  shown(): ShownHolds {
    const holds = distinctBy(this.#holds, ({ kind, provider, message, until }) => [kind, JSON.stringify(provider), message, until ?? '']);
    return { holds, runs: new Map(this.#heldRuns) };
  }

  nothingWaitsForAHold(): void {
    this.#holds.length = 0;
    this.#heldRuns.clear();
  }

  hold(runId: string, hold: QueueHold): void {
    this.#holds.push(hold);
    this.#heldRuns.set(runId, hold);
  }

  async isHeld({ provider, session_id, run_id }: Asked): Promise<boolean> {
    const limit = this.#limitOf(provider);
    this.#computer ??= await this.#gate.computerHolds(this.#nodeId);
    const found = limit === null ? [...this.#computer] : [...this.#computer, limit];
    const signedOut = this.#signInHold(provider, session_id, found.length > 0);
    if (signedOut !== null) found.push(signedOut);
    this.#holds.push(...found);
    const [first] = found;
    if (first === undefined) {
      this.#computer = null;
      return false;
    }
    if (run_id !== null) this.#heldRuns.set(run_id, first);
    return true;
  }

  #signInHold(provider: string, sessionId: string | null, isHeldAlready: boolean): QueueHold | null {
    const mayClaim = isHeldAlready ? null : sessionId;
    const hold = this.#signedOut.get(provider) ?? this.#gate.signIns.queueHold(provider, mayClaim);
    if (hold === null || (isHeldAlready && hold.kind === 'overloaded')) return null;
    this.#signedOut.set(provider, hold);
    return hold;
  }
}
