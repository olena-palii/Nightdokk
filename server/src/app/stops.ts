import { InvalidValueError } from '../core/errors.ts';
import type { ProviderEvent } from '../core/providers.ts';
import { changeSession, type Session, type StopKind } from '../core/session.ts';
import { type SessionState, TERMINAL_STATES, transition } from '../core/stateMachine.ts';
import { millisecondsBetween, type Time } from '../core/time.ts';

const STOP_MESSAGES: Readonly<Record<StopKind, string>> = {
  sign_in: 'The provider is signed out',
  time_limit: 'The time limit was reached',
  cost_limit: 'The cost limit was reached',
  stalled: 'No output for 20 minutes',
};
const STALL_AFTER_MS = 20 * 60_000;

export interface Stopped {
  readonly kind: StopKind;
  readonly message: string;
}

export type Still = (session: Session) => boolean;

export const stoppedBy = (kind: StopKind): Stopped => ({ kind, message: STOP_MESSAGES[kind] });

export class SessionArchivedError extends InvalidValueError {
  override readonly name = 'SessionArchivedError';
  constructor() {
    super('The session is archived');
  }
}

export class StopOutdatedError extends InvalidValueError {
  override readonly name = 'StopOutdatedError';
  constructor(number: number) {
    super(`Stop ${String(number)} is not the session's current stop`);
  }
}

export function isStalled(session: Session, now: Time, quietFrom: Time): boolean {
  const lastSign = session.last_activity_at ?? session.updated_at;
  const quietSince = lastSign > quietFrom ? lastSign : quietFrom;
  return session.open_tool_calls === 0 && millisecondsBetween(quietSince, now) >= STALL_AFTER_MS;
}

export function acknowledged(session: Session, number: number): Session {
  if (session.stop?.number !== number) throw new StopOutdatedError(number);
  return changeSession(session, { stop: { ...session.stop, acknowledged: true } });
}

function changeOfOpenToolCalls(event: ProviderEvent): number {
  if (event.kind === 'tool_call') return event.running ? 1 : 0;
  return event.kind === 'tool_result' ? -event.count : 0;
}

export function trackToolCalls(session: Session, event: ProviderEvent): Session {
  const open = Math.max(0, session.open_tool_calls + changeOfOpenToolCalls(event));
  return open === session.open_tool_calls ? session : changeSession(session, { open_tool_calls: open });
}

export const whileRunning =
  (still: Still): Still =>
  (session) =>
    session.state === 'running' && still(session);

export function requireCancellable(session: Session): void {
  if (session.archived_at !== null) throw new SessionArchivedError();
  transition(session.state, 'cancelled');
}

export function progressChanges(session: Session, state: SessionState, now: Time): Partial<Session> {
  const isRunning = state === 'running';
  return {
    state,
    updated_at: now,
    last_activity_at: isRunning ? now : session.last_activity_at,
    open_tool_calls: isRunning ? 0 : session.open_tool_calls,
    started_at: session.started_at ?? (isRunning ? now : null),
    finished_at: TERMINAL_STATES.has(state) ? now : null,
  };
}

export function stopChanges(session: Session, error: string | Stopped | null): Partial<Session> {
  if (error === null || typeof error === 'string') {
    return { error_message: error, stop_count: session.stop_count, stop: session.stop };
  }
  const number = session.stop_count + 1;
  return { error_message: error.message, stop_count: number, stop: { number, kind: error.kind, acknowledged: false } };
}
