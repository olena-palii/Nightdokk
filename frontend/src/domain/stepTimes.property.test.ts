import fc from 'fast-check';
import { expect, it } from 'vitest';
import { stepTime } from './stepTimes';

const instant = fc
  .date({ min: new Date('2026-01-01'), max: new Date('2026-12-31'), noInvalidDate: true })
  .map((date) => date.toISOString());
const maybe = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: null });

it('gives a time only to a step that started, and never one below zero', () => {
  fc.assert(
    fc.property(maybe(instant), maybe(instant), maybe(instant), instant, (runStart, started_at, finished_at, now) => {
      const time = stepTime({ started_at: runStart, finished_at: null }, { started_at, finished_at }, Date.parse(now));
      expect(time === null).toBe(started_at === null);
      expect(Math.min(time?.start ?? 0, time?.minutes ?? 0)).toBeGreaterThanOrEqual(0);
    }),
  );
});

it('puts a step after the time that passed before it, and grows with the time it works', () => {
  fc.assert(
    fc.property(instant, fc.nat(5_000), fc.nat(5_000), (began, before, worked) => {
      const after = (minutes: number) => new Date(Date.parse(began) + minutes * 60_000).toISOString();
      const step = { started_at: after(before), finished_at: null };
      expect(stepTime({ started_at: began, finished_at: null }, step, Date.parse(after(before + worked)))).toEqual({
        start: before,
        minutes: worked,
      });
    }),
  );
});

it('ends a step that never finished together with its run', () => {
  fc.assert(
    fc.property(instant, fc.nat(5_000), fc.nat(5_000), (began, worked, later) => {
      const after = (minutes: number) => new Date(Date.parse(began) + minutes * 60_000).toISOString();
      const run = { started_at: began, finished_at: after(worked) };
      const step = { started_at: began, finished_at: null };
      expect(stepTime(run, step, Date.parse(after(worked + later)))).toEqual({ start: 0, minutes: worked });
    }),
  );
});
