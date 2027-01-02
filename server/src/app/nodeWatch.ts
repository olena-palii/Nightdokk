import { NodeUnavailableError } from '../core/errors.ts';
import type { ExecutorsForRecovery } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import type { NodeRepositoryPort } from '../core/repositories.ts';
import { guarded } from './background.ts';
import type { NodeStates } from './nodes.ts';
import { MAX_WORKING_RUNS } from './runQueue.ts';
import type { SessionRecovery } from './sessionRecovery.ts';

interface WatchParts {
  readonly nodes: Pick<NodeRepositoryPort, 'saveHeartbeat'>;
  readonly executors: ExecutorsForRecovery;
  readonly recovery: Pick<SessionRecovery, 'recover'>;
  readonly clock: ClockPort;
  readonly log: Log;
}

export class NodeWatch implements NodeStates {
  readonly #parts: WatchParts;
  readonly #recovered = new Set<string>();
  readonly #answering = new Set<string>();
  readonly #reported = new Set<string>();

  constructor(parts: WatchParts) {
    this.#parts = parts;
  }

  isRecovered(nodeId: string): boolean {
    return this.#recovered.has(nodeId);
  }

  isDown(nodeId: string): boolean {
    return !(this.isRecovered(nodeId) && this.#answering.has(nodeId));
  }

  runsAtOnce(): number {
    return MAX_WORKING_RUNS;
  }

  async requireAvailable(nodeId: string): Promise<void> {
    if (!this.isRecovered(nodeId) || !(await this.#answers(nodeId))) throw new NodeUnavailableError();
  }

  async look(nodeId: string): Promise<void> {
    const { nodes, clock, log } = this.#parts;
    if (!this.isRecovered(nodeId)) await guarded(log, () => this.#recover(nodeId), 'The sessions could not be recovered');
    const check = async (): Promise<void> => {
      if (await this.#answers(nodeId)) this.#answering.add(nodeId);
      else this.#answering.delete(nodeId);
    };
    await guarded(log, check, 'Podman check failed');
    const save = (): void => nodes.saveHeartbeat(nodeId, this.#answering.has(nodeId), clock.now());
    await guarded(log, save, "The node's heartbeat could not be saved");
  }

  #answers(nodeId: string): Promise<boolean> {
    return this.#parts.executors.beforeRecovery(nodeId).node.isAvailable();
  }

  async #recover(nodeId: string): Promise<void> {
    try {
      await this.#parts.recovery.recover(nodeId);
      this.#recovered.add(nodeId);
    } catch (error) {
      if (!(error instanceof NodeUnavailableError)) throw error;
      if (!this.#reported.has(nodeId)) {
        this.#parts.log.warning('Podman does not answer, so the sessions wait to be recovered');
      }
      this.#reported.add(nodeId);
    }
  }
}
