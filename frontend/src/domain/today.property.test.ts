import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dayBefore } from './today';

const day = fc
  .date({ min: new Date('1970-01-01T00:00:00Z'), max: new Date('2200-12-31T00:00:00Z'), noInvalidDate: true })
  .map((date) => date.toISOString().slice(0, 10));
const span = fc.integer({ min: -4000, max: 4000 });

describe('dayBefore', () => {
  it('always returns a calendar date', () => {
    fc.assert(
      fc.property(span, day, (days, from) => {
        expect(dayBefore(days, from)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }),
    );
  });

  it('moves back by zero days to the same day and by a negative count forward', () => {
    fc.assert(
      fc.property(day, fc.integer({ min: 1, max: 4000 }), (from, days) => {
        expect(dayBefore(0, from)).toBe(from);
        expect(dayBefore(days, from) < from).toBe(true);
        expect(dayBefore(-days, from) > from).toBe(true);
      }),
    );
  });

  it('adds up: going back a then b days equals going back a + b, and going back then forward is a no-op', () => {
    fc.assert(
      fc.property(day, span, span, (from, a, b) => {
        expect(dayBefore(b, dayBefore(a, from))).toBe(dayBefore(a + b, from));
        expect(dayBefore(-a, dayBefore(a, from))).toBe(from);
      }),
    );
  });

  it('puts whole weeks on the same weekday', () => {
    fc.assert(
      fc.property(day, fc.integer({ min: -500, max: 500 }), (from, weeks) => {
        const weekday = (value: string) => new Date(`${value}T00:00:00Z`).getUTCDay();
        expect(weekday(dayBefore(weeks * 7, from))).toBe(weekday(from));
      }),
    );
  });
});
