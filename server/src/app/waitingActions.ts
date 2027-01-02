import type { Log } from '../core/log.ts';
import type { Spawn } from './background.ts';
import type { SessionStops } from './sessionStops.ts';
import type { StartGate } from './starting.ts';

interface WaitingParts {
  readonly stops: Pick<SessionStops, 'waitingSessions' | 'carryOut'>;
  readonly starts: Pick<StartGate, 'holdStop'>;
  readonly spawn: Spawn;
  readonly log: Log;
}

export class WaitingActions {
  readonly #parts: WaitingParts;
  readonly #underWay = new Set<string>();
  readonly #reported = new Set<string>();

  constructor(parts: WaitingParts) {
    this.#parts = parts;
  }

  carryOutSoon(sessionId: string): void {
    if (this.#underWay.has(sessionId)) return;
    this.#underWay.add(sessionId);
    const letGo = this.#parts.starts.holdStop();
    this.#parts.spawn(() => this.#run(sessionId).finally(letGo), `The action of session ${sessionId} ended unexpectedly`);
  }

  carryOutWaiting(): void {
    for (const sessionId of this.#parts.stops.waitingSessions()) this.carryOutSoon(sessionId);
  }

  async #run(sessionId: string): Promise<void> {
    try {
      await this.#parts.stops.carryOut(sessionId);
      this.#reported.delete(sessionId);
    } catch (error) {
      if (!this.#reported.has(sessionId)) this.#parts.log.error(`The action of session ${sessionId} is tried again`, error);
      this.#reported.add(sessionId);
    } finally {
      this.#underWay.delete(sessionId);
    }
  }
}
