import type { Connection } from '../executor/connection.ts';
import { NodeExecutors } from '../executor/nodeExecutors.ts';

export class WatchedExecutors extends NodeExecutors {
  readonly #connected: PromiseWithResolvers<undefined>[] = [];
  #count = 0;

  override connect(nodeId: string, connection: Connection): void {
    super.connect(nodeId, connection);
    this.#count += 1;
    this.#at(this.#count).resolve(undefined);
  }

  get count(): number {
    return this.#count;
  }

  connected(count: number): Promise<undefined> {
    return this.#at(count).promise;
  }

  #at(count: number): PromiseWithResolvers<undefined> {
    return (this.#connected[count] ??= Promise.withResolvers<undefined>());
  }
}
