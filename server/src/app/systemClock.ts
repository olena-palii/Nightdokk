import type { AwakeClockPort } from '../core/providers.ts';
import { type Time, timeOf } from '../core/time.ts';

const LOOK_MS = 500;
const LONGEST_AWAKE_GAP_MS = 750;

export class SystemClock implements AwakeClockPort {
  #awake = 0;
  #last = performance.now();

  constructor() {
    setInterval(() => void this.awakeSeconds(), LOOK_MS).unref();
  }

  now(): Time {
    return timeOf(new Date());
  }

  awakeSeconds(): number {
    const now = performance.now();
    this.#awake += Math.min(now - this.#last, LONGEST_AWAKE_GAP_MS);
    this.#last = now;
    return this.#awake / 1000;
  }
}
