import type { BackgroundJob } from './background.ts';
import { repeat } from './background.ts';
import type { NodeWatch } from './nodeWatch.ts';

const LOOK_MS = 10_000;

interface LoopParts {
  readonly nodeId: string;
  readonly nodes: Pick<NodeWatch, 'look'>;
}

export class NodeLoop implements BackgroundJob {
  readonly #parts: LoopParts;
  readonly #firstLook = Promise.withResolvers<undefined>();

  constructor(parts: LoopParts) {
    this.#parts = parts;
  }

  get firstLook(): Promise<undefined> {
    return this.#firstLook.promise;
  }

  async run(stopped: AbortSignal): Promise<void> {
    const stop = new Promise<void>((resolve) => stopped.addEventListener('abort', () => resolve(), { once: true }));
    if (stopped.aborted) return;
    const look = (): Promise<void> => Promise.race([this.#parts.nodes.look(this.#parts.nodeId), stop]);
    await look();
    this.#firstLook.resolve(undefined);
    await repeat(LOOK_MS, stopped, look);
  }
}
