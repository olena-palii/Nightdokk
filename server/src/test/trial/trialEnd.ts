import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { freeMemoryMb } from './ownPodman.ts';

const LEAST_FREE_MB = 1000;
const MOST_FAILURES = 5;

export async function within<T>(seconds: number, what: string, work: Promise<T>): Promise<T> {
  const limit = new AbortController();
  const late = wait(seconds * 1000, undefined, { signal: limit.signal }).then(() => {
    throw new Error(`Not within ${String(seconds)} s: ${what}`);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    limit.abort();
    late.catch(() => undefined);
  }
}

export class TrialEnd {
  readonly #broken = Promise.withResolvers<never>();
  readonly #enough = new AbortController();
  #leastFree = Number.POSITIVE_INFINITY;

  constructor() {
    this.#broken.promise.catch(() => undefined);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.on(signal, () => {
        console.log('The trial stops and cleans up. This takes up to a minute');
        this.break(new Error(`${signal} stopped it`));
      });
    }
  }

  get leastFree(): string {
    return `At least ${String(this.#leastFree)} MB of memory were free for containers`;
  }

  get signal(): AbortSignal {
    return this.#enough.signal;
  }

  break(error: unknown): void {
    this.#broken.reject(error);
  }

  async whole(scenes: Promise<void>): Promise<void> {
    await Promise.race([scenes, this.#broken.promise]);
  }

  async stopLooking(looking: Promise<unknown>): Promise<void> {
    this.#enough.abort();
    await within(30, 'the last looks', looking).catch((error: unknown) => console.log(String(error)));
  }

  async guardMemory(): Promise<void> {
    let failures = 0;
    while (!this.signal.aborted) {
      try {
        const free = await freeMemoryMb();
        failures = 0;
        this.#leastFree = Math.min(this.#leastFree, free);
        if (free < LEAST_FREE_MB) this.break(new Error(`only ${String(free)} MB of memory are free for containers`));
      } catch (error) {
        failures += 1;
        if (failures === MOST_FAILURES) this.break(error);
      }
      await wait(1000);
    }
  }
}
