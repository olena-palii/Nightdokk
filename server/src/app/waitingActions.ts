import { StoppingError } from '../core/errors.ts';
import type { Log } from '../core/log.ts';
import type { Spawn } from './background.ts';
import type { SessionStops } from './sessionStops.ts';
import type { StartGate } from './starting.ts';

interface WaitingParts {
  readonly stops: Pick<SessionStops, 'waitingSessions' | 'carryOut'>;
  readonly starts: Pick<StartGate, 'starting'>;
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
    this.#parts.spawn(() => this.#run(sessionId), `The action of session ${sessionId} ended unexpectedly`);
  }

  carryOutWaiting(): void {
    for (const sessionId of this.#parts.stops.waitingSessions()) this.carryOutSoon(sessionId);
  }

  async #run(sessionId: string): Promise<void> {
    const { starts, stops } = this.#parts;
    try {
      await starts.starting(() => stops.carryOut(sessionId));
      this.#reported.delete(sessionId);
    } catch (error) {
      this.#report(sessionId, error);
    } finally {
      this.#underWay.delete(sessionId);
    }
  }

  #report(sessionId: string, error: unknown): void {
    const { log } = this.#parts;
    if (error instanceof StoppingError) {
      log.info(`The action of session ${sessionId} waits for the next start`);
      return;
    }
    if (!this.#reported.has(sessionId)) log.error(`The action of session ${sessionId} is tried again`, error);
    this.#reported.add(sessionId);
  }
}
