import { UnsavedFailedStartError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import { type ConnectionsPort, StartRefusedError } from '../core/providers.ts';
import { changeSession, isClosing, type ResumeProblem, type Session } from '../core/session.ts';
import type { AgentOrder, AgentStarts } from './agentStarts.ts';
import type { SessionContainers } from './containers.ts';
import { FailedStarts } from './failedStarts.ts';
import { namingOf } from './sessionHolds.ts';
import type { SessionRecords, SessionStates } from './sessionStates.ts';
import type { SessionStops } from './sessionStops.ts';
import type { SessionTurns } from './sessionTurns.ts';

export const NO_CONNECTION: ResumeProblem = {
  kind: 'no_connection',
  error: 'The connection to the provider has not held for one minute',
};

interface LaunchParts {
  readonly records: SessionRecords;
  readonly executors: Executors;
  readonly connections: Pick<ConnectionsPort, 'noteStart'>;
  readonly turns: SessionTurns;
  readonly states: SessionStates;
  readonly containers: SessionContainers;
  readonly stops: SessionStops;
  readonly starts: AgentStarts;
  readonly log: Log;
}

export interface Launch {
  readonly order: AgentOrder;
  readonly beforeStart?: () => Promise<void>;
  readonly mayStart?: () => boolean;
  readonly saveWith?: () => undefined;
}

export class SessionLaunches {
  readonly failedStarts: FailedStarts;
  readonly #parts: LaunchParts;

  constructor(parts: LaunchParts) {
    this.#parts = parts;
    this.failedStarts = new FailedStarts((id, error) => this.#saveFailedStartIfFree(id, error), parts.log);
  }

  launch(session: Session, launch: Launch): Promise<Session> {
    return this.#parts.turns.turn(session.id, { turn: 'change', outlasts: 'nothing' }, async (isFree) => {
      if (!isFree || !this.#isStill(session)) return this.#stored(session.id);
      await this.#stopEarlier(session);
      if (!this.#isStill(session)) return this.#stored(session.id);
      this.#forgetUnlessRefused(session.id);
      const container = await this.#startAgent(session, launch);
      if (container === null) return this.#stored(session.id);
      try {
        return this.#save(session, container, launch);
      } catch (error) {
        await this.#stopUnsaved(session, container, error);
        throw error;
      }
    });
  }

  async failStart(sessionId: string, error: string): Promise<Session> {
    try {
      return await this.#parts.turns.turn(sessionId, { turn: 'end', outlasts: 'anything' }, () => this.#saveFailedStart(sessionId, error));
    } catch (reason) {
      this.failedStarts.noteUnsaved(sessionId, error, reason);
      throw new UnsavedFailedStartError(error, { cause: reason });
    }
  }

  #stored(sessionId: string): Session {
    return this.#parts.records.sessions.getSession(sessionId);
  }

  #isStill(session: Session): boolean {
    const current = this.#stored(session.id);
    return (
      !isClosing(current) &&
      current.archived_at === null &&
      current.state === session.state &&
      current.container_id === session.container_id
    );
  }

  #forgetUnlessRefused(sessionId: string): void {
    const { sessions } = this.#parts.records;
    sessions.transaction(() => {
      const session = this.#stored(sessionId);
      const { branch_fetch } = session;
      if (branch_fetch === null || branch_fetch.kind === 'forbidden_mention') return;
      sessions.updateSession(changeSession(session, { branch_fetch: null }));
    });
  }

  #stopEarlier(session: Session): Promise<void> {
    const stopAll = (): Promise<void> => this.#parts.containers.stopAll(session);
    if (session.state !== 'provisioning') return stopAll();
    return this.#parts.starts.untilAnswered({ isWanted: () => this.#isStill(session) }, stopAll);
  }

  async #startAgent(session: Session, { mayStart, ...launch }: Launch): Promise<string | null> {
    const { starts, executors, connections } = this.#parts;
    const { containers } = executors.of(session.node_id);
    const mayStartNow = (): boolean => {
      if (mayStart?.() === false || !this.#isStill(session)) return false;
      connections.noteStart(session.provider);
      return true;
    };
    try {
      return await starts.start({ ...launch, containers, isWanted: () => this.#isStill(session), mayStart: mayStartNow });
    } catch (error) {
      if (!(error instanceof StartRefusedError)) throw error;
      this.#nameProblem(session, error.problem ?? NO_CONNECTION);
      return null;
    }
  }

  async #stopUnsaved(session: Session, container: string, reason: unknown): Promise<void> {
    try {
      await this.#parts.containers.stop(session, container);
    } catch (error) {
      this.#parts.log.error(`The launch of session ${session.id} is not saved, and its agent is not stopped`, reason);
      throw error;
    }
  }

  #save(session: Session, container: string, { saveWith }: Launch): Session {
    const recovery = { ...session.recovery, failed_resumes: 0, problem: null };
    const started = changeSession(session, { container_id: container, recovery, stream_line_offset: 0 });
    return this.#parts.records.sessions.transaction(() => {
      const current = this.#stored(session.id);
      if (isClosing(current)) return current;
      saveWith?.();
      return this.#parts.states.move(started, 'running');
    });
  }

  #nameProblem(expected: Session, found: ResumeProblem): void {
    const { still, save } = namingOf(this.#parts.records.sessions, expected, found);
    this.#parts.stops.saveIfStill(expected.id, still, save);
  }

  #saveFailedStartIfFree(sessionId: string, error: string): Promise<Session | null> {
    return this.#parts.turns.turnIfFree(sessionId, (isFree) => (isFree ? this.#saveFailedStart(sessionId, error) : null));
  }

  #saveFailedStart(sessionId: string, error: string): Session {
    return this.#parts.records.sessions.transaction(() => {
      const current = this.#stored(sessionId);
      if (isClosing(current) || current.state !== 'provisioning') return current;
      return this.#parts.states.move(current, 'failed', { error });
    });
  }
}
