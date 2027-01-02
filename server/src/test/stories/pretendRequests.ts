import { ExecutorFailedError, NodeTimeoutError } from '../../core/errors.ts';
import type { RequestName, Trouble } from './story.ts';

export type Ask = <T>(name: RequestName, about: unknown, work: () => T) => Promise<T>;

export class PretendRequests {
  readonly #held = new Map<RequestName, PromiseWithResolvers<undefined>>();
  readonly #troubles = new Map<RequestName, Trouble>();
  readonly #watchers = new Set<() => void>();
  #sent: Record<string, unknown>[] = [];
  #isGone = false;

  get isGone(): boolean {
    return this.#isGone;
  }

  set isGone(gone: boolean) {
    this.#isGone = gone;
    this.tell();
  }

  takeSent(): readonly Record<string, unknown>[] {
    const sent = this.#sent;
    this.#sent = [];
    return sent;
  }

  get isHolding(): boolean {
    return this.#held.size > 0;
  }

  get isSettled(): boolean {
    return this.#held.size === 0 && this.#troubles.size === 0;
  }

  hold(name: RequestName): void {
    if (this.#held.has(name)) throw new Error(`${name} is held already`);
    this.#held.set(name, Promise.withResolvers());
  }

  letGo(name: RequestName): void {
    const held = this.#held.get(name);
    if (held === undefined) throw new Error(`No request ${name} is held`);
    this.#held.delete(name);
    held.resolve(undefined);
  }

  nextGets(name: RequestName, trouble: Trouble): void {
    this.#troubles.set(name, trouble);
  }

  requirePodman(): void {
    if (this.#isGone) throw new ExecutorFailedError('Cannot connect to Podman');
  }

  tell(): void {
    for (const watcher of this.#watchers) watcher();
    this.#watchers.clear();
  }

  news(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      this.#watchers.add(resolve);
      signal?.addEventListener('abort', () => resolve(), { once: true });
    });
  }

  readonly ask: Ask = async (name, about, work) => {
    this.#sent.push({ [name]: about });
    await this.#held.get(name)?.promise;
    this.requirePodman();
    const trouble = this.#troubles.get(name);
    this.#troubles.delete(name);
    if (trouble === 'refused') throw new ExecutorFailedError(`Podman refused: ${name}`);
    const result = work();
    this.tell();
    if (trouble !== undefined) throw new NodeTimeoutError();
    return result;
  };
}
