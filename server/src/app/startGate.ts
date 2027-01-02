import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { StoppingError } from '../core/errors.ts';
import type { StartGate } from './starting.ts';

export class ServerStartGate implements StartGate {
  readonly #inside = new AsyncLocalStorage<{ isOver: boolean }>();
  readonly #waiting = new Set<() => void>();
  #starting = 0;
  #deadline: number | null = null;

  get isStopping(): boolean {
    return this.#deadline !== null;
  }

  async starting<T>(work: () => T | Promise<T>): Promise<T> {
    const isInside = this.#inside.getStore()?.isOver === false;
    if (this.isStopping && !isInside) throw new StoppingError();
    const start = { isOver: false };
    const letGo = this.holdStop();
    try {
      return await this.#inside.run(start, work);
    } finally {
      start.isOver = true;
      letGo();
    }
  }

  holdStop(): () => void {
    this.#starting += 1;
    return () => {
      this.#starting -= 1;
      if (this.#starting === 0) for (const wake of this.#waiting) wake();
    };
  }

  stop(milliseconds: number): { readonly deadline: number } {
    this.#deadline ??= performance.now() + milliseconds;
    return { deadline: this.#deadline };
  }

  async allStartsEnded(): Promise<boolean> {
    if (this.#deadline === null) throw new Error('Request the stop before waiting for it');
    if (this.#starting > 0) await this.#endOrDeadline(Math.max(0, this.#deadline - performance.now()));
    return this.#starting === 0;
  }

  async #endOrDeadline(milliseconds: number): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const wake = (): void => resolve(undefined);
    const timer = setTimeout(wake, milliseconds);
    this.#waiting.add(wake);
    await promise;
    clearTimeout(timer);
    this.#waiting.delete(wake);
  }
}
