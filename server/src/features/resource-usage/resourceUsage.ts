import { setTimeout as wait } from 'node:timers/promises';
import type { BackgroundJob } from '../../app/background.ts';
import { ExpectedError } from '../../core/errors.ts';
import type { ContainerCeiling, ContainerPort, ContainerReading, Executors } from '../../core/executor.ts';
import type { Log } from '../../core/log.ts';
import type { ContainerLoad, RunResources } from './models.ts';
import type { SqliteResourceUsageRepository } from './repository.ts';

const SAMPLE_MS = 10_000;

interface Waiting {
  readonly now: () => number;
  readonly pause: (milliseconds: number, stopped: AbortSignal) => Promise<unknown>;
}

const REAL_WAITING: Waiting = {
  now: () => performance.now(),
  pause: (milliseconds, signal) => wait(milliseconds, undefined, { signal }).catch(() => undefined),
};

interface ResourceUsageParts {
  readonly repository: SqliteResourceUsageRepository;
  readonly executors: Executors;
  readonly nodeId: string;
  readonly isWorking: () => boolean;
  readonly log: Log;
}

export class ResourceUsage implements BackgroundJob {
  readonly #parts: ResourceUsageParts;
  readonly #waiting: Waiting;
  #previous: ReadonlyMap<string, ContainerReading> = new Map();
  #current: ReadonlyMap<string, ContainerLoad> = new Map();
  #ceiling: ContainerCeiling | null = null;
  #isFailing = false;

  constructor(parts: ResourceUsageParts, waiting = REAL_WAITING) {
    this.#parts = parts;
    this.#waiting = waiting;
  }

  async run(stopped: AbortSignal): Promise<void> {
    const { now, pause } = this.#waiting;
    let due = now() + SAMPLE_MS;
    for (;;) {
      await pause(Math.max(0, due - now()), stopped);
      if (stopped.aborted) return;
      await this.sample();
      do due += SAMPLE_MS;
      while (due <= now());
    }
  }

  async sample(): Promise<void> {
    try {
      const readings = this.#parts.isWorking() ? await this.#containers.load() : null;
      if (readings === null) {
        this.#forget();
        return;
      }
      const loads = new Map(readings.map((reading) => [reading.session, this.#loadOf(reading)]));
      if (loads.size > 0) this.#parts.repository.raisePeaks(loads);
      this.#previous = new Map(readings.map((reading) => [reading.container, reading]));
      this.#current = loads;
      this.#isFailing = false;
    } catch (error) {
      this.#forget();
      if (!this.#isFailing) this.#parts.log.error('The load of the containers could not be measured', error);
      this.#isFailing = true;
    }
  }

  async ofRun(runId: string): Promise<RunResources | null> {
    const peaks = this.#parts.repository.runPeaks(runId);
    if (peaks === null) return null;
    const sessions = [...peaks].map(([session_id, peak]) => ({ session_id, current: this.#current.get(session_id) ?? null, peak }));
    return { ceiling: await this.#knownCeiling(), sessions };
  }

  get #containers(): ContainerPort {
    return this.#parts.executors.of(this.#parts.nodeId).containers;
  }

  async #knownCeiling(): Promise<ContainerCeiling | null> {
    try {
      this.#ceiling = await this.#containers.ceiling();
    } catch (error) {
      if (!(error instanceof ExpectedError)) throw error;
    }
    return this.#ceiling;
  }

  #forget(): void {
    this.#previous = new Map();
    this.#current = new Map();
  }

  #loadOf({ container, cpu_micros, taken_micros, memory_bytes }: ContainerReading): ContainerLoad {
    const before = this.#previous.get(container);
    if (before === undefined || taken_micros <= before.taken_micros) return { cpu: null, memory_bytes };
    return { cpu: Math.max(0, cpu_micros - before.cpu_micros) / (taken_micros - before.taken_micros), memory_bytes };
  }
}
