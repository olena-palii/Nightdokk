import { once } from 'node:events';
import type { StartGate } from '../app/starting.ts';
import { StoppingError } from '../core/errors.ts';

export class StopRequest {
  readonly #starts: StartGate;
  readonly #waitMs: number;
  readonly #stopping = new AbortController();
  #isRestart = false;

  constructor(starts: StartGate, waitMs: number) {
    this.#starts = starts;
    this.#waitMs = waitMs;
  }

  get signal(): AbortSignal {
    return this.#stopping.signal;
  }

  get asked(): Promise<unknown> {
    return this.signal.aborted ? Promise.resolve() : once(this.signal, 'abort');
  }

  get isRestart(): boolean {
    return this.#isRestart;
  }

  get deadline(): number {
    return this.#starts.stop(this.#waitMs).deadline;
  }

  askToStop(): void {
    this.#isRestart = false;
    this.#stop();
  }

  askToRestart(): void {
    if (!this.signal.aborted) this.#isRestart = true;
    this.#stop();
  }

  #stop(): void {
    this.#starts.stop(this.#waitMs);
    this.#stopping.abort(new StoppingError());
  }
}
