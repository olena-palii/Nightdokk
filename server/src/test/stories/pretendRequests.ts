import { ExecutorFailedError, NodeTimeoutError } from '../../core/errors.ts';
import { RemoteError, type RemoteProblem } from '../../core/pullRequests.ts';
import type { GitHubRequest, GitHubTrouble, PodmanRequest, RequestName } from './story.ts';

const PROBLEMS: Record<Exclude<GitHubTrouble, 'no answer'>, readonly [RemoteProblem, string]> = {
  refused: ['refused', 'GitHub refused'],
  'signed out': ['signed_out', 'GitHub knows no account'],
  unreachable: ['unreachable', 'GitHub does not answer'],
};

export class PretendRequests {
  readonly #held = new Map<RequestName, PromiseWithResolvers<undefined>>();
  readonly #troubles = new Map<RequestName, GitHubTrouble>();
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

  nextGets(name: RequestName, trouble: GitHubTrouble): void {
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

  writeDown(name: string, about: unknown): void {
    this.#sent.push({ [name]: about });
  }

  async #arrive(name: RequestName, about: unknown): Promise<void> {
    if (about !== null) this.writeDown(name, about);
    await this.#held.get(name)?.promise;
  }

  #takeTrouble(name: RequestName): GitHubTrouble | undefined {
    const trouble = this.#troubles.get(name);
    this.#troubles.delete(name);
    return trouble;
  }

  async askGitHub<T>(name: GitHubRequest, about: unknown, work: () => T): Promise<T> {
    await this.#arrive(name, about);
    const trouble = this.#takeTrouble(name);
    if (trouble !== undefined && trouble !== 'no answer') {
      const [problem, message] = PROBLEMS[trouble];
      throw new RemoteError(problem, `${message}: ${name}`);
    }
    const result = work();
    if (trouble !== undefined) throw new RemoteError('unreachable', `The answer of GitHub was lost: ${name}`);
    return result;
  }

  async ask<T>(name: PodmanRequest, about: unknown, work: () => T): Promise<T> {
    await this.#arrive(name, about);
    this.requirePodman();
    const trouble = this.#takeTrouble(name);
    if (trouble === 'refused') throw new ExecutorFailedError(`Podman refused: ${name}`);
    const result = work();
    this.tell();
    if (trouble !== undefined) throw new NodeTimeoutError();
    return result;
  }
}
