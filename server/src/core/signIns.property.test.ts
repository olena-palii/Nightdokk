import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { ProviderEvent } from './providers.ts';
import { isSignedOut, mayTry, shownSignIn, unknownSignIn } from './signIns.ts';

const SIGN_OUT: ProviderEvent = { kind: 'stop', stop: 'sign_in', message: 'Not logged in' };
const PROOFS: ProviderEvent[] = [
  { kind: 'tool_call', name: 'Read', running: true },
  { kind: 'waiting_input', prompt: 'Which?' },
  { kind: 'completed' },
  { kind: 'rate_limit', resets_at: null, window: null, overloaded: false },
];
const SILENT: ProviderEvent[] = [
  { kind: 'session_id', session_id: 'id' },
  { kind: 'warning', shape: 'shape' },
  { kind: 'error', message: 'broken' },
  { kind: 'retry', reason: 'transient', message: '503' },
  { kind: 'stop', stop: 'cost_limit', message: 'too much' },
  { kind: 'rate_limit', resets_at: null, window: null, overloaded: true },
];

it('the first event that says something decides', () => {
  const telling = fc.option(fc.constantFrom(SIGN_OUT, ...PROOFS));
  const after = fc.array(fc.constantFrom(...SILENT, ...PROOFS, SIGN_OUT));
  fc.assert(
    fc.property(fc.array(fc.constantFrom(...SILENT)), telling, after, (before, event, rest) => {
      if (event === null) expect(shownSignIn(before)).toBeNull();
      else expect(shownSignIn([...before, event, ...rest])).toBe(event !== SIGN_OUT);
    }),
  );
});

it('a try needs a sign in after the agent that showed the sign out', () => {
  const count = fc.integer({ min: 0, max: 5 });
  fc.assert(
    fc.property(fc.constantFrom(null, true, false), count, count, (works, shown_by, signed_in_at) => {
      const known = { provider: 'claude', works, shown_by, signed_in_at };
      expect(isSignedOut(known)).toBe(works === false);
      expect(mayTry(known)).toBe(works !== false || signed_in_at > shown_by);
    }),
  );
});

it('an agent may start when nothing is known about the sign in', () => {
  fc.assert(
    fc.property(fc.string(), (provider) => {
      expect(unknownSignIn(provider)).toEqual({ provider, shown_by: 0, works: null, signed_in_at: 0 });
      expect(mayTry(unknownSignIn(provider))).toBe(true);
    }),
  );
});
