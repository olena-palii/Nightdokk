import type { BackgroundJob } from './background.ts';
import { endsWithin, repeat } from './background.ts';
import type { NodeWatch } from './nodeWatch.ts';

const LOOK_MS = 10_000;
const LAST_LOOK_MS = 10_000;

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
    const look = async (): Promise<void> => {
      const looking = this.#parts.nodes.look(this.#parts.nodeId);
      await Promise.race([looking, stop]);
      if (stopped.aborted) await endsWithin(looking, LAST_LOOK_MS);
    };
    await look();
    this.#firstLook.resolve(undefined);
    await repeat(LOOK_MS, stopped, look);
  }
}
