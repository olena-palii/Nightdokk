import type { Log } from '../core/log.ts';
import type { SessionRepositoryPort } from '../core/repositories.ts';
import { type BackgroundJob, guarded, repeat } from './background.ts';
import type { NodeStates } from './nodes.ts';

const LOOK_MS = 1000;

interface KeepAwakeParts {
  readonly sessions: Pick<SessionRepositoryPort, 'hasWorkingSession'>;
  readonly states: Pick<NodeStates, 'isDown'>;
  readonly nodeId: string;
  readonly hold: (isAwake: boolean) => void;
  readonly log: Log;
}

export class KeepAwake implements BackgroundJob {
  readonly #parts: KeepAwakeParts;

  constructor(parts: KeepAwakeParts) {
    this.#parts = parts;
  }

  tick(): void {
    const { sessions, states, nodeId, hold } = this.#parts;
    hold(sessions.hasWorkingSession() && !states.isDown(nodeId));
  }

  async run(stopped: AbortSignal): Promise<void> {
    await repeat(LOOK_MS, stopped, () => guarded(this.#parts.log, () => this.tick(), 'The computer could not be kept awake'));
    this.#parts.hold(false);
  }
}
