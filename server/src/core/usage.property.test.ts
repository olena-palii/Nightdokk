import fc from 'fast-check';
import { expect, it } from 'vitest';
import { NOW } from '../test/samples.ts';
import { create } from './model.ts';
import { LimitWindow } from './usage.ts';

const windowOf = (remaining_pct: number | null, source: LimitWindow['source']) => () =>
  create(LimitWindow, { provider: 'claude', account_id: 'default', window_kind: '5h', remaining_pct, source, updated_at: NOW });

it('limit window remaining pct property', () => {
  fc.assert(
    fc.property(fc.double(), (percent) => {
      if (percent >= 0 && percent <= 100) expect(windowOf(percent, 'provider_telemetry')().remaining_pct).toBe(percent);
      else expect(windowOf(percent, 'provider_telemetry')).toThrow('remaining_pct');
    }),
  );
});

it('a signal of a used up limit says that nothing remains', () => {
  fc.assert(
    fc.property(fc.option(fc.double({ min: 0, max: 100, noNaN: true })), (percent) => {
      if (percent === 0) expect(windowOf(percent, 'rate_limit_signal')().remaining_pct).toBe(percent);
      else expect(windowOf(percent, 'rate_limit_signal')).toThrow('rate_limit_signal must report remaining_pct == 0.0');
    }),
  );
});
