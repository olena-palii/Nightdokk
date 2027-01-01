import fc from 'fast-check';
import { expect, it } from 'vitest';
import { NOW } from '../test/samples.ts';
import { create } from './model.ts';
import { isUsedUp } from './providerLimits.ts';
import { later } from './time.ts';
import { LimitSource, LimitWindow } from './usage.ts';

const HOUR = 3_600_000;
const ages = fc.oneof(fc.integer({ min: 0, max: 9 * HOUR }), fc.constantFrom(2 * HOUR, 2 * HOUR + 1));

const windowOf = (source: LimitSource, left: number): LimitWindow =>
  create(LimitWindow, {
    provider: 'codex',
    account_id: 'default',
    window_kind: '7d',
    remaining_pct: left,
    resets_at: later(NOW, 72 * HOUR),
    source,
    updated_at: NOW,
  });

it('nothing is used up while some is left', () => {
  fc.assert(
    fc.property(fc.double({ min: 0.1, max: 100, noNaN: true }), ages, (left, age) => {
      expect(isUsedUp(windowOf('provider_telemetry', left), later(NOW, age))).toBe(false);
    }),
  );
});

it('a used up number counts for two hours and a refusal longer', () => {
  fc.assert(
    fc.property(fc.constantFrom(...LimitSource.options), ages, (source, age) => {
      const lasts = age <= 2 * HOUR || source === 'rate_limit_signal';
      expect(isUsedUp(windowOf(source, 0), later(NOW, age))).toBe(lasts);
    }),
  );
});
