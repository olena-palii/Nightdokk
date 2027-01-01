import { z } from 'zod';
import { InvalidTransitionError } from './errors.ts';

export const SessionState = z.enum([
  'queued',
  'provisioning',
  'running',
  'waiting_input',
  'paused_limit',
  'paused_user',
  'completed',
  'failed',
  'cancelled',
]);
export type SessionState = z.infer<typeof SessionState>;

export const TERMINAL_STATES: ReadonlySet<SessionState> = new Set(['completed', 'failed', 'cancelled']);
export const WORKING_STATES: ReadonlySet<SessionState> = new Set(['queued', 'provisioning', 'running']);

export const ALLOWED_TRANSITIONS: Readonly<Record<SessionState, readonly SessionState[]>> = {
  queued: ['provisioning', 'cancelled'],
  provisioning: ['running', 'failed', 'cancelled'],
  running: ['waiting_input', 'paused_limit', 'paused_user', 'completed', 'failed', 'cancelled'],
  waiting_input: ['running', 'paused_user', 'failed', 'cancelled'],
  paused_limit: ['running', 'paused_user', 'failed', 'cancelled'],
  paused_user: ['running', 'cancelled'],
  completed: ['running'],
  failed: [],
  cancelled: [],
};

export function checkedTransition<S extends string>(table: Readonly<Record<S, readonly S[]>>, current: S, target: S): S {
  if (!table[current].includes(target)) throw new InvalidTransitionError(current, target);
  return target;
}

export function transition(current: SessionState, target: SessionState, { ofRun = true } = {}): SessionState {
  if (current === 'completed' && !ofRun) throw new InvalidTransitionError(current, target);
  return checkedTransition(ALLOWED_TRANSITIONS, current, target);
}
