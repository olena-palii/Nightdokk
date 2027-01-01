import fc from 'fast-check';
import { expect, it } from 'vitest';
import { aSession, NOW } from '../test/samples.ts';
import { create } from './model.ts';
import { limitHold } from './queueHolds.ts';
import type { Session } from './session.ts';
import { later, type Time } from './time.ts';
import { LimitSource, LimitWindow } from './usage.ts';

const MINUTE = 60_000;
const providers = fc.constantFrom('claude', 'codex');
const moments = fc.option(fc.integer({ min: -3000, max: 3000 }).map((minutes) => later(NOW, minutes * MINUTE)));

const windowLists = fc.array(
  fc
    .record({
      provider: providers,
      window_kind: fc.constantFrom('5h' as const, '7d' as const),
      remaining_pct: fc.constantFrom(0, 40),
      resets_at: moments,
    })
    .map((fields) => create(LimitWindow, { ...fields, account_id: 'default', source: 'provider_telemetry', updated_at: NOW })),
  { maxLength: 4 },
);

const sessionLists = fc.array(
  fc
    .record({ provider: providers, limit_reset: moments, next_limit_try: moments, resumeAt: moments, overloads: fc.constantFrom(0, 0, 1) })
    .map(({ provider, resumeAt, ...recovery }) =>
      aSession({
        provider,
        state: resumeAt === null ? 'running' : 'paused_limit',
        paused_limit: resumeAt === null ? null : { resume_at: resumeAt },
        recovery,
      }),
    ),
  { maxLength: 3 },
);

const endsOf = ({ recovery }: Session): Time[] =>
  recovery.overloads > 0 ? [] : [recovery.limit_reset, recovery.next_limit_try].filter((end) => end !== null);

it('a limit holds until its last reset and then until the due runs have continued', () => {
  fc.assert(
    fc.property(windowLists, sessionLists, (windows, sessions) => {
      const usedUp = windows
        .filter(({ provider, remaining_pct }) => provider === 'claude' && remaining_pct === 0)
        .flatMap(({ resets_at }) => resets_at ?? []);
      const limited = sessions.filter((session) => session.provider === 'claude' && endsOf(session).length > 0);
      const last = [...usedUp, ...limited.flatMap(endsOf)].sort().at(-1);
      const hold = limitHold('claude', windows, sessions, NOW);
      const due = limited.some(({ paused_limit }) => paused_limit !== null && paused_limit.resume_at <= NOW);
      if (last !== undefined && later(last, MINUTE) > NOW) {
        expect(hold).toEqual({
          kind: 'usage_limit',
          provider: 'claude',
          message: 'The usage limit of claude is reached',
          until: later(last, MINUTE),
        });
      } else if (due) {
        expect(hold).toEqual({
          kind: 'usage_limit',
          provider: 'claude',
          message: 'Runs paused for the usage limit of claude continue first',
          until: null,
        });
      } else expect(hold).toBeNull();
    }),
  );
});

it('an old number never holds a run but a refusal does', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 600 }), fc.constantFrom(...LimitSource.options), (age, source) => {
      const window = create(LimitWindow, {
        provider: 'claude',
        account_id: 'default',
        window_kind: '7d',
        remaining_pct: 0,
        resets_at: later(NOW, 3 * 24 * 60 * MINUTE),
        source,
        updated_at: later(NOW, -age * MINUTE),
      });
      expect(limitHold('claude', [window], [], NOW) !== null).toBe(age <= 120 || source === 'rate_limit_signal');
    }),
  );
});

it('sessions and windows of another provider never matter', () => {
  fc.assert(
    fc.property(windowLists, sessionLists, (windows, sessions) => {
      const isOwn = ({ provider }: { provider: string }) => provider === 'claude';
      const expected = limitHold('claude', windows.filter(isOwn), sessions.filter(isOwn), NOW);
      expect(limitHold('claude', windows, sessions, NOW)).toEqual(expected);
    }),
  );
});
