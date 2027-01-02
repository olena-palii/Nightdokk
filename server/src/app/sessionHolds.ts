import { NodeUnavailableError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import type { ClockPort } from '../core/providers.ts';
import type { Session } from '../core/session.ts';
import { holdForProblem } from './recovery.ts';
import type { SessionStates } from './sessionStates.ts';
import type { SessionStops } from './sessionStops.ts';

interface HoldParts {
  readonly executors: Executors;
  readonly clock: ClockPort;
  readonly states: SessionStates;
  readonly stops: SessionStops;
}

export class SessionHolds {
  readonly #parts: HoldParts;

  constructor(parts: HoldParts) {
    this.#parts = parts;
  }

  async holdForProblem(expected: Session, error: Error): Promise<void> {
    const { executors, clock, states, stops } = this.#parts;
    const isDown = error instanceof NodeUnavailableError || !(await executors.of(expected.node_id).node.isAvailable());
    if (!isDown && expected.state === 'running') return;
    const still = ({ container_id, state }: Session): boolean => container_id === expected.container_id && state === expected.state;
    await stops.saveIfFree(expected.id, still, (session) =>
      states.hold(session, holdForProblem(session, error.message, { now: clock.now(), isAvailable: !isDown })),
    );
  }
}
