import type { Closing } from '../core/endings.ts';
import { SessionIsClosingError } from '../core/errors.ts';
import type { Locks } from '../core/lock.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import { changeSession, isClosing, isFinishing, type Session } from '../core/session.ts';
import type { SessionContainers } from './containers.ts';
import type { SessionRecords, SessionStates } from './sessionStates.ts';
import type { SessionTurns } from './sessionTurns.ts';
import { requireCancellable, type Still, type Stopped } from './stops.ts';

interface StopParts {
  readonly records: SessionRecords;
  readonly clock: ClockPort;
  readonly turns: SessionTurns;
  readonly logTurns: Locks;
  readonly states: SessionStates;
  readonly containers: SessionContainers;
  readonly logs: { compress(sessionId: string): Promise<void> };
  readonly log: Log;
}

type Save = (session: Session) => Session;
type SavesEnd = () => boolean | Promise<boolean>;

export interface Accepted {
  readonly session: Session;
  readonly isNew: boolean;
}

export class SessionStops {
  readonly #parts: StopParts;

  constructor(parts: StopParts) {
    this.#parts = parts;
  }

  waitingSessions(): string[] {
    return this.#parts.records.actions.waitingSessions();
  }

  acceptCancel(sessionId: string): Accepted {
    return this.#accept(sessionId, (session) => {
      if (isClosing(session)) return false;
      requireCancellable(session);
      this.#saveClosing(session, 'cancel');
      return true;
    });
  }

  acceptArchive(sessionId: string): Accepted {
    return this.#accept(sessionId, (session) => this.#saveArchive(session));
  }

  acceptArchives(sessionIds: readonly string[], endRun: () => undefined): string[] {
    const archived = this.#parts.records.sessions.transaction(() => {
      endRun();
      return sessionIds.filter((id) => this.#saveArchive(this.#session(id)));
    });
    for (const id of archived) this.#parts.turns.askToCancel(id);
    return archived;
  }

  carryOut(sessionId: string): Promise<Session> {
    const { turns, containers, records, states, logs } = this.#parts;
    return turns.turnOfACancel(sessionId, async () => {
      const session = this.#session(sessionId);
      if (!isClosing(session)) return this.#carryOutEnding(session);
      await containers.stopAll(session);
      const closed = records.sessions.transaction(() => states.close(this.#session(sessionId)));
      turns.cancelIsOver(sessionId);
      if (closed.archived_at !== null) await logs.compress(sessionId);
      return closed;
    });
  }

  end(sessionId: string, error: string | Stopped, still: Still): Promise<Session> {
    return this.stop(sessionId, still, (session) => this.#parts.states.saveFailure(session, error));
  }

  async stop(sessionId: string, still: Still, save: Save): Promise<Session> {
    const { turns, logTurns } = this.#parts;
    const ended = await turns.turnOfAStop(sessionId, (isFree) =>
      this.#endAndCarryOut(sessionId, () => isFree && logTurns.hold(sessionId, () => this.saveIfStill(sessionId, still, save))),
    );
    return ended ?? this.#session(sessionId);
  }

  report(sessionId: string, still: Still, save: Save): Promise<Session> {
    return this.reportAfter(sessionId, () => this.saveIfStill(sessionId, still, save));
  }

  async reportAfter(sessionId: string, savesEnd: SavesEnd): Promise<Session> {
    const ended = await this.#parts.turns.turnOfAReport(sessionId, (isFree) => this.#endAndCarryOut(sessionId, () => isFree && savesEnd()));
    return ended ?? this.#session(sessionId);
  }

  saveIfStill(sessionId: string, still: Still, save: Save): boolean {
    return this.#parts.records.sessions.transaction(() => {
      const session = this.#session(sessionId);
      const isAccepted = session.archived_at === null && !isFinishing(session) && still(session);
      if (isAccepted) save(session);
      return isAccepted;
    });
  }

  saveIfFree(sessionId: string, still: Still, save: Save): Promise<boolean> {
    return this.#parts.turns.turnIfFree(sessionId, (isFree) => isFree && this.saveIfStill(sessionId, still, save));
  }

  saveAlone(sessionId: string, save: (session: Session) => Session): Promise<Session> {
    return this.#parts.turns.turn(sessionId, { turn: 'end', outlasts: 'anything' }, () =>
      this.#parts.records.sessions.transaction(() => save(this.#session(sessionId))),
    );
  }

  changeContainers(sessionId: string, change: (session: Session) => Promise<void>): Promise<void> {
    return this.#parts.turns.turnIfFree(sessionId, async (isFree) => {
      const session = this.#session(sessionId);
      if (isFree && !isClosing(session)) await change(session);
    });
  }

  stopContainers(sessionId: string, still: Still): Promise<boolean> {
    return this.#parts.turns.turn(sessionId, { turn: 'end', outlasts: 'an_end' }, async (isFree) => {
      const session = this.#session(sessionId);
      if (!isFree || isClosing(session)) throw new SessionIsClosingError();
      const isStill = still(session);
      if (isStill) await this.#parts.containers.stopAll(session);
      return isStill;
    });
  }

  #session(sessionId: string): Session {
    return this.#parts.records.sessions.getSession(sessionId);
  }

  #accept(sessionId: string, save: (session: Session) => boolean): Accepted {
    const isNew = this.#parts.records.sessions.transaction(() => save(this.#session(sessionId)));
    if (isNew) this.#parts.turns.askToCancel(sessionId);
    return { session: this.#session(sessionId), isNew };
  }

  #saveArchive(session: Session): boolean {
    if (session.archiving || session.archived_at !== null) return false;
    this.#saveClosing(session, 'archive');
    return true;
  }

  #saveClosing(session: Session, kind: Closing): void {
    const { records, clock } = this.#parts;
    records.actions.saveClosing(session.id, kind, clock.now());
    records.sessions.updateSession(changeSession(session, { question_id: null }));
  }

  async #endAndCarryOut(sessionId: string, savesEnd: SavesEnd): Promise<Session | null> {
    if (!(await savesEnd())) return null;
    try {
      return await this.#carryOutEnding(this.#session(sessionId));
    } catch (error) {
      this.#parts.log.error(`The end of session ${sessionId} is tried again`, error);
      return this.#session(sessionId);
    }
  }

  async #carryOutEnding(session: Session): Promise<Session> {
    if (!session.ending) return session;
    const { containers, records, states } = this.#parts;
    await containers.stopAll(session, { ended: session.container_id });
    return records.sessions.transaction(() => {
      const current = this.#session(session.id);
      return current.ending ? states.carryOutEnding(current) : current;
    });
  }
}
