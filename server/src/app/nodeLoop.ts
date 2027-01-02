import type { ClockPort } from '../core/providers.ts';
import { millisecondsBetween, type Time } from '../core/time.ts';
import type { Log } from '../core/log.ts';
import { type BackgroundJob, endsSoonAfter, guarded, repeat } from './background.ts';
import type { BranchFetches } from './branchFetches.ts';
import type { ContainerCleanup } from './containerCleanup.ts';
import type { LimitScheduler } from './limitScheduler.ts';
import type { NodeWatch } from './nodeWatch.ts';
import type { Retention } from './retention.ts';
import type { WaitingActions } from './waitingActions.ts';

const ROUND_MS = 1000;
const LOOK_MS = 10_000;
const CONTAINERS_MS = 10_000;
const CLEANUP_MS = 60 * 60 * 1000;
const RETENTION_MS = 24 * 60 * 60 * 1000;
const RETENTION_AGAIN_MS = 5 * 60 * 1000;

interface LoopParts {
  readonly nodeId: string;
  readonly nodes: Pick<NodeWatch, 'look' | 'isRecovered' | 'isDown'>;
  readonly scheduler: Pick<LimitScheduler, 'tick' | 'restartSilence'>;
  readonly retention: Pick<Retention, 'run'>;
  readonly fetches: Pick<BranchFetches, 'fetchAll'>;
  readonly moveRuns: (nodeId: string) => Promise<void>;
  readonly localChecks: { tick(): Promise<void> };
  readonly waitingActions: Pick<WaitingActions, 'carryOutWaiting'>;
  readonly cleanup: Pick<ContainerCleanup, 'stopUnneeded' | 'removeFinished'>;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Rest {
  readonly since: Time;
  readonly pause: number;
}

type Step = (isDue: boolean, work: () => Promise<unknown>) => Promise<void>;

export class NodeLoop implements BackgroundJob {
  readonly #parts: LoopParts;
  readonly #firstLook = Promise.withResolvers<undefined>();
  #lookRest: Rest | null = null;
  #retentionRest: Rest | null = null;
  #actionsRest: Rest | null = null;
  #containersRest: Rest | null = null;
  #cleanupRest: Rest | null = null;

  constructor(parts: LoopParts) {
    this.#parts = parts;
  }

  get firstLook(): Promise<undefined> {
    return this.#firstLook.promise;
  }

  async run(stopped: AbortSignal): Promise<void> {
    if (stopped.aborted) return;
    await this.#look(stopped);
    this.#firstLook.resolve(undefined);
    await repeat(ROUND_MS, stopped, () => this.runDue(stopped));
  }

  async runDue(stopped: AbortSignal): Promise<void> {
    const { nodeId, nodes } = this.#parts;
    const step: Step = async (isDue, work) => {
      if (isDue && !stopped.aborted) await work();
    };
    await step(this.#isDue(this.#lookRest), () => this.#look(stopped));
    await step(!nodes.isDown(nodeId) && this.#isDue(this.#actionsRest), () => this.#carryOutActions());
    await step(nodes.isRecovered(nodeId), () => this.#watchSessions());
    await step(this.#isDue(this.#retentionRest), () => this.#keepDatabase());
    if (!nodes.isDown(nodeId)) await this.#workWithPodman(step);
  }

  async #look(stopped: AbortSignal): Promise<void> {
    const { nodeId, nodes } = this.#parts;
    await endsSoonAfter(stopped, nodes.look(nodeId));
    this.#lookRest = this.#restFor(LOOK_MS);
  }

  async #carryOutActions(): Promise<void> {
    await this.#guarded(() => this.#parts.waitingActions.carryOutWaiting(), 'Waiting actions could not be listed');
    this.#actionsRest = this.#restFor(CONTAINERS_MS);
  }

  async #watchSessions(): Promise<void> {
    const { nodeId, nodes, scheduler } = this.#parts;
    const isDown = nodes.isDown(nodeId);
    if (isDown) scheduler.restartSilence();
    await this.#guarded(() => scheduler.tick({ isDown }), 'Limit scheduler tick failed');
  }

  async #keepDatabase(): Promise<void> {
    let next = RETENTION_AGAIN_MS;
    const keep = async (): Promise<void> => {
      const { isComplete } = await this.#parts.retention.run();
      if (isComplete) next = RETENTION_MS;
    };
    await this.#guarded(keep, 'Retention scheduler tick failed');
    this.#retentionRest = this.#restFor(next);
  }

  async #workWithPodman(step: Step): Promise<void> {
    const { nodeId, fetches, moveRuns, localChecks, cleanup } = this.#parts;
    await step(true, () => this.#guarded(() => fetches.fetchAll(nodeId), 'Branch fetch scheduler tick failed'));
    await step(true, () => this.#guarded(() => moveRuns(nodeId), 'Orchestrator scheduler tick failed'));
    await step(true, () => this.#guarded(() => localChecks.tick(), 'Local checks tick failed'));
    await step(this.#isDue(this.#containersRest), async () => {
      await this.#guarded(() => cleanup.stopUnneeded(nodeId), 'Unneeded containers could not be listed');
      this.#containersRest = this.#restFor(CONTAINERS_MS);
    });
    await step(this.#isDue(this.#cleanupRest), async () => {
      await this.#guarded(() => cleanup.removeFinished(nodeId), 'Container cleanup failed');
      this.#cleanupRest = this.#restFor(CLEANUP_MS);
    });
  }

  #guarded(work: () => void | Promise<void>, failure: string): Promise<boolean> {
    return guarded(this.#parts.log, work, failure);
  }

  #isDue(rest: Rest | null): boolean {
    if (rest === null) return true;
    const rested = millisecondsBetween(rest.since, this.#parts.clock.now());
    return rested < 0 || rested >= rest.pause;
  }

  #restFor(pause: number): Rest {
    return { since: this.#parts.clock.now(), pause };
  }
}
