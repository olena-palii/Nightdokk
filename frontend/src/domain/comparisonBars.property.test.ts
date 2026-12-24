import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { comparisonBars, winnerOf, type ComparedValues } from './comparisonBars';

const amount = fc.oneof(fc.double({ min: 0, max: 1e12, noNaN: true }), fc.integer({ min: 0, max: 3 }));
const better = fc.constantFrom<ComparedValues['better']>('low', 'high', null);
const compared: fc.Arbitrary<ComparedValues> = fc.record({ a: amount, b: amount, better });

describe('comparison bars', () => {
  it('keeps both shares within 0 and 100 and fills the larger side', () => {
    fc.assert(
      fc.property(compared, (values) => {
        const { a, b } = comparisonBars(values);
        for (const { share } of [a, b]) {
          expect(share).toBeGreaterThanOrEqual(0);
          expect(share).toBeLessThanOrEqual(100 + 1e-9);
        }
        expect(Math.max(a.share, b.share)).toBeCloseTo(Math.max(values.a, values.b) > 0 ? 100 : 0);
        if (values.a >= values.b) expect(a.share).toBeGreaterThanOrEqual(b.share);
      }),
    );
  });

  it('mirrors the winner when the two sides swap places', () => {
    fc.assert(
      fc.property(compared, ({ a, b, better: direction }) => {
        const straight = comparisonBars({ a, b, better: direction });
        const swapped = comparisonBars({ a: b, b: a, better: direction });
        expect(swapped).toEqual({ a: straight.b, b: straight.a });
        expect(straight.a.strong && straight.b.strong).toBe(false);
      }),
    );
  });

  it('picks the other side when the better direction flips, and nobody on a tie', () => {
    fc.assert(
      fc.property(amount, amount, (a, b) => {
        const low = winnerOf({ a, b, better: 'low' });
        const high = winnerOf({ a, b, better: 'high' });
        expect([low, high].sort()).toEqual(a === b ? [null, null] : ['a', 'b']);
        expect(winnerOf({ a, b, better: null })).toBeNull();
      }),
    );
  });
});
