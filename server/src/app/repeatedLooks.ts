import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import { later, type Time } from '../core/time.ts';
import { type BackgroundJob, endsSoonAfter, guarded, repeat } from './background.ts';

const LOOK_MS = 2000;
const TRY_AGAIN_MS = 60_000;

interface Looked<T> {
  readonly what: string;
  listed(): readonly T[];
  keyOf(each: T): string;
  isDue?(each: T, now: Time): boolean;
  look(each: T, stopped: AbortSignal): Promise<void>;
}

interface LookParts {
  readonly clock: ClockPort;
  readonly log: Log;
}

export class RepeatedLooks<T> implements BackgroundJob {
  readonly #looked: Looked<T>;
  readonly #clock: ClockPort;
  readonly #log: Log;
  #notBefore = new Map<string, Time>();

  constructor(looked: Looked<T>, { clock, log }: LookParts) {
    this.#looked = looked;
    this.#clock = clock;
    this.#log = log;
  }

  async run(stopped: AbortSignal): Promise<void> {
    await repeat(LOOK_MS, stopped, () =>
      guarded(this.#log, () => endsSoonAfter(stopped, this.tick(stopped)), `Nightdokk could not look at ${this.#looked.what}`),
    );
  }

  async tick(stopped: AbortSignal): Promise<void> {
    const listed = this.#looked.listed();
    const keys = new Set(listed.map((each) => this.#looked.keyOf(each)));
    this.#notBefore = new Map([...this.#notBefore].filter(([key]) => keys.has(key)));
    for (const each of listed) {
      if (stopped.aborted) return;
      const now = this.#clock.now();
      const notBefore = this.#notBefore.get(this.#looked.keyOf(each)) ?? now;
      if (notBefore <= now && this.#looked.isDue?.(each, now) !== false) await this.#looked.look(each, stopped);
    }
  }

  tryAgainLater(each: T, now: Time, milliseconds = TRY_AGAIN_MS): void {
    this.#notBefore.set(this.#looked.keyOf(each), later(now, milliseconds));
  }
}
