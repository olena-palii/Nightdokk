import { isDeepStrictEqual } from 'node:util';
import { NodeUnavailableError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import type { ClockPort } from '../core/providers.ts';
import type { SessionRepositoryPort } from '../core/repositories.ts';
import type { ResumeProblem, Session } from '../core/session.ts';
import { type Hold, holdForConnection, holdForProblem, withProblem } from './recovery.ts';
import type { SessionStates } from './sessionStates.ts';
import type { SessionStops } from './sessionStops.ts';
import { type Still, whileRunning } from './stops.ts';

const SILENT = 'No output after the connection was lost';

interface Naming {
  readonly still: Still;
  readonly save: (session: Session) => Session;
}

export const namingOf = (sessions: SessionRepositoryPort, expected: Session, found: ResumeProblem): Naming => ({
  still: ({ container_id, state, recovery }) =>
    container_id === expected.container_id && state === expected.state && recovery.problem?.kind !== found.kind,
  save: (session) => {
    const named = withProblem(session, found);
    sessions.updateSession(named);
    return named;
  },
});

interface HoldParts {
  readonly sessions: SessionRepositoryPort;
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

  async noteProblem(expected: Session, found: ResumeProblem): Promise<void> {
    const { still, save } = namingOf(this.#parts.sessions, expected, found);
    await this.#parts.stops.saveIfFree(expected.id, still, save);
  }

  async changePause(expected: Session, hold: Hold): Promise<void> {
    const isSame = ({ paused_limit, recovery }: Session): boolean =>
      isDeepStrictEqual(paused_limit, expected.paused_limit) && isDeepStrictEqual(recovery, expected.recovery);
    await this.#parts.stops.saveIfFree(expected.id, isSame, (session) => this.#parts.states.hold(session, hold));
  }

  waitForConnection(sessionId: string, still: Still): Promise<Session> {
    const { clock, states, stops } = this.#parts;
    return stops.stop(sessionId, whileRunning(still), (session) => states.hold(session, holdForConnection(session, SILENT, clock.now())));
  }
}
