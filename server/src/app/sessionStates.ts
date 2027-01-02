import { type ActionRepositoryPort, Ending } from '../core/endings.ts';
import { InvalidValueError } from '../core/errors.ts';
import type { DomainEvent, NewEvent } from '../core/events.ts';
import { create } from '../core/model.ts';
import type { ClockPort } from '../core/providers.ts';
import type { EventRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import { changeSession, type Session } from '../core/session.ts';
import { type SessionState, transition, WORKING_STATES } from '../core/stateMachine.ts';
import type { Fail, Hold } from './recovery.ts';
import { progressChanges, type Stopped, stopChanges } from './stops.ts';

export interface SessionRecords {
  readonly sessions: SessionRepositoryPort;
  readonly events: EventRepositoryPort;
  readonly actions: ActionRepositoryPort;
}

interface MoveReason {
  readonly ending?: Ending | null;
  readonly error?: string | Stopped | null;
}

export class SessionStates {
  readonly #records: SessionRecords;
  readonly #clock: ClockPort;

  constructor(records: SessionRecords, clock: ClockPort) {
    this.#records = records;
    this.#clock = clock;
  }

  event(session: Session, event: NewEvent): DomainEvent {
    return this.#records.events.appendEvent(session.id, event, this.#clock.now());
  }

  move(session: Session, wanted: SessionState, { ending = null, error = null }: MoveReason = {}): Session {
    const state = transition(session.state, wanted);
    const updated = changeSession(session, {
      paused_limit: ending?.paused ?? null,
      question_id: ending?.question_id ?? null,
      ...progressChanges(session, state, this.#clock.now()),
      ...stopChanges(session, error),
    });
    this.#records.sessions.transaction(() => {
      this.#records.sessions.updateSession(updated);
      this.event(updated, { kind: 'state_changed', payload: { state } });
    });
    return updated;
  }

  saveEnding(session: Session, ending: Ending): Session {
    const { container_id } = session;
    if (container_id === null) throw new InvalidValueError('Only a session with a container can end its work');
    return this.#records.sessions.transaction(() => {
      this.#records.sessions.updateSession(session);
      this.#records.actions.saveEnding(session.id, container_id, ending, this.#clock.now());
      return changeSession(session, { ending: true });
    });
  }

  saveFailure(session: Session, error: string | Stopped): Session {
    const reason = typeof error === 'string' ? { error } : { error: error.message, stop: error.kind };
    return this.saveEnding(session, create(Ending, { state: 'failed', ...reason }));
  }

  carryOutEnding(session: Session): Session {
    const ending = this.#records.actions.waitingEnding(session.id);
    const error = ending.stop === null ? ending.error : { kind: ending.stop, message: ending.error ?? '' };
    return this.#records.sessions.transaction(() => {
      this.#records.actions.carriedOut(session.id, this.#clock.now());
      return this.move(changeSession(session, { ending: false }), ending.state, { ending, error });
    });
  }

  close(session: Session): Session {
    const now = this.#clock.now();
    return this.#records.sessions.transaction(() => {
      this.#records.actions.carriedOut(session.id, now);
      const open = changeSession(session, { cancelling: false, archiving: false });
      const isCancelled = session.cancelling || WORKING_STATES.has(session.state);
      const ended = isCancelled ? this.move(open, 'cancelled') : open;
      if (!session.archiving) return ended;
      const archived = changeSession(ended, { archived_at: now, updated_at: now });
      this.#records.sessions.updateSession(archived);
      return archived;
    });
  }

  hold(session: Session, outcome: Hold | Fail): Session {
    if (outcome.kind === 'fail') {
      if (session.state === 'running') return this.saveFailure(session, outcome.message);
      return this.move(session, 'failed', { error: outcome.message });
    }
    const paused = { resume_at: outcome.resume_at };
    if (session.state === 'running') {
      const held = changeSession(session, { recovery: outcome.recovery });
      return this.saveEnding(held, create(Ending, { state: 'paused_limit', paused }));
    }
    const held = changeSession(session, { recovery: outcome.recovery, paused_limit: paused });
    this.#records.sessions.updateSession(held);
    return held;
  }
}
