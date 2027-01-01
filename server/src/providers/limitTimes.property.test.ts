import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { AwareDatetime, TimeInNumbers, timeOfSeconds } from './limitTimes.ts';

const milliseconds = fc.integer({ min: Date.UTC(1900), max: Date.UTC(2500) });
const LAST_IN_SECONDS = 20_000_000_000;

describe('the times in answers about limits', () => {
  it('reads every form of a time in a string as the same time', () => {
    fc.assert(
      fc.property(milliseconds, fc.constantFrom('T', 't', ' ', '_'), fc.constantFrom('Z', 'z', '+00:00', '+0000'), (time, middle, zone) => {
        const iso = new Date(time).toISOString();
        expect(AwareDatetime.parse(iso.replace('T', middle).replace('Z', zone))).toBe(iso);
      }),
    );
  });

  it('reads a number as seconds, and a larger one as milliseconds', () => {
    fc.assert(
      fc.property(fc.integer({ min: -LAST_IN_SECONDS, max: LAST_IN_SECONDS }), (seconds) => {
        expect(TimeInNumbers.parse(seconds)).toBe(new Date(seconds * 1000).toISOString());
      }),
    );
    fc.assert(
      fc.property(fc.integer({ min: LAST_IN_SECONDS + 1, max: Date.UTC(9999) }), (time) => {
        expect(TimeInNumbers.parse(time)).toBe(new Date(time).toISOString());
      }),
    );
  });

  it('refuses a number outside the years 1 to 9999', () => {
    fc.assert(
      fc.property(fc.integer({ min: Date.UTC(10_000), max: Number.MAX_SAFE_INTEGER }), (time) => {
        expect(TimeInNumbers.safeParse(time).success).toBe(false);
        expect(timeOfSeconds(time)).toBeNull();
      }),
    );
  });
});
