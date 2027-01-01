import { expect, it } from 'vitest';
import { aSession, NOW } from '../test/samples.ts';
import { changeSession } from './session.ts';

const stop = { number: 1, kind: 'stalled' } as const;

it('session paused limit and branch invariants', () => {
  expect(() => aSession({ state: 'paused_limit' })).toThrow("paused_limit must be set if and only if state is 'paused_limit'");
  expect(() => aSession({ state: 'running', paused_limit: { resume_at: NOW } })).toThrow('paused_limit');
  expect(() => aSession({ branch_name: 'feature/wrong' })).toThrow('branch_name must be');
});

it('a question belongs to a session that waits, and a stop to one that failed', () => {
  expect(() => aSession({ state: 'running', question_id: 1 })).toThrow("question_id must only be set when state is 'waiting_input'");
  expect(aSession({ state: 'waiting_input', question_id: 1 }).question_id).toBe(1);
  expect(() => aSession({ state: 'running', stop, stop_count: 1 })).toThrow('stop must only be set when the session failed');
  expect(() => aSession({ state: 'failed', stop, stop_count: 2 })).toThrow('stop must be the latest stop');
  expect(aSession({ state: 'failed', stop, stop_count: 1 }).stop).toEqual({ ...stop, acknowledged: false });
});

it('an archived session may have a fetched branch in every state', () => {
  const branch_fetch = { kind: 'failed', at: NOW, error: 'No space' } as const;
  expect(aSession({ state: 'waiting_input', archived_at: NOW, branch_fetch }).branch_fetch).toEqual(branch_fetch);
});

it('a session changes without a step when its state stays', () => {
  const session = aSession({ state: 'failed' });
  expect(changeSession(session, { state: 'failed', error_message: 'Broken' }).error_message).toBe('Broken');
  expect(session.error_message).toBeNull();
  expect(session.recovery).toEqual({
    retries: 0,
    continued: false,
    limit_reset: null,
    next_limit_try: null,
    overloads: 0,
    failed_resumes: 0,
    outside_stops: 0,
    lost_connections: 0,
    conversation_lost: false,
    problem: null,
  });
});
