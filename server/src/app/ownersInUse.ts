import type { ContainersInUse } from './sessions.ts';

export class OwnersInUse implements ContainersInUse {
  readonly #owners = new Set<string>();

  async using<T>(ownerId: string, work: () => Promise<T>): Promise<T> {
    this.#owners.add(ownerId);
    try {
      return await work();
    } finally {
      this.#owners.delete(ownerId);
    }
  }

  has(ownerId: string): boolean {
    return this.#owners.has(ownerId);
  }
}
