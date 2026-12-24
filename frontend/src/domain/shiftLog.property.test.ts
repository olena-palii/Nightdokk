import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cellsOf, latestShifts, MAX_CELLS } from './shiftLog';

const minutes = fc.double({ min: 0, max: 1e6, noNaN: true });
const entries = fc.array(fc.record({ id: fc.uuid(), title: fc.string(), minutes, startedMinAgo: fc.integer({ min: 0, max: 1e6 }) }), {
  maxLength: 60,
});

describe('the shift log for every input', () => {
  it('draws whole cells inside the header, and never fewer for a longer run', () => {
    fc.assert(
      fc.property(minutes, minutes, (a, b) => {
        const [short, long] = [cellsOf(Math.min(a, b)), cellsOf(Math.max(a, b))];
        expect(Number.isInteger(short)).toBe(true);
        expect(short).toBeGreaterThanOrEqual(1);
        expect(long).toBeLessThanOrEqual(MAX_CELLS);
        expect(short).toBeLessThanOrEqual(long);
      }),
    );
  });

  it('keeps the newest entries, oldest first, and leaves the input alone', () => {
    fc.assert(
      fc.property(entries, fc.integer({ min: 1, max: 60 }), (all, limit) => {
        const before = [...all];
        const shown = latestShifts(all, limit);
        const newest = all.map(({ startedMinAgo }) => startedMinAgo).sort((a, b) => a - b);
        expect(all).toEqual(before);
        expect(shown.map(({ startedMinAgo }) => startedMinAgo).reverse()).toEqual(newest.slice(0, limit));
      }),
    );
  });
});
