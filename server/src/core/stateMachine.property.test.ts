import fc from 'fast-check';
import { expect, it } from 'vitest';
import { aSession, ID, idOf, NOW } from '../test/samples.ts';
import { InvalidTransitionError } from './errors.ts';
import { changeSession, type Session } from './session.ts';
import { SessionState, TERMINAL_STATES, transition } from './stateMachine.ts';

const LIFECYCLE: Record<SessionState, SessionState[]> = {
  queued: ['provisioning', 'cancelled'],
  provisioning: ['running', 'failed', 'cancelled'],
  running: ['waiting_input', 'paused_limit', 'paused_user', 'completed', 'failed', 'cancelled'],
  waiting_input: ['running', 'paused_user', 'cancelled', 'failed'],
  paused_limit: ['running', 'paused_user', 'cancelled', 'failed'],
  paused_user: ['running', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};
const fetch = { kind: 'fetched', at: NOW, head: null } as const;

function enter(session: Session, state: SessionState): Session {
  return changeSession(session, { state, paused_limit: state === 'paused_limit' ? { resume_at: NOW } : null, branch_fetch: null });
}

function tryEverything(session: Session, ofRun: boolean): SessionState[] {
  const next: SessionState[] = ofRun && session.state === 'completed' ? ['running'] : LIFECYCLE[session.state];
  for (const wanted of SessionState.options.filter((state) => !next.includes(state))) {
    expect(() => transition(session.state, wanted, { ofRun })).toThrow(InvalidTransitionError);
    if (wanted !== session.state) expect(() => changeSession(session, { state: wanted })).toThrow(InvalidTransitionError);
  }
  const isFinal = LIFECYCLE[session.state].length === 0;
  expect(TERMINAL_STATES.has(session.state)).toBe(isFinal);
  if (isFinal) expect(changeSession(session, { branch_fetch: fetch }).branch_fetch).toEqual(fetch);
  else expect(() => changeSession(session, { branch_fetch: fetch })).toThrow('the session is over');
  return next;
}

it('session lifecycle', () => {
  fc.assert(
    fc.property(fc.boolean(), fc.array(fc.nat(), { maxLength: 30 }), (ofRun, choices) => {
      let session = aSession({ orchestrator: ofRun ? { run_id: idOf(2), step_id: 'implement' } : null, branch_name: `nightdokk/${ID}` });
      for (const choice of choices) {
        const next = tryEverything(session, ofRun);
        const target = next[choice % Math.max(next.length, 1)];
        if (target === undefined) return;
        session = enter(session, target);
        expect(session.state).toBe(target);
      }
    }),
  );
});
