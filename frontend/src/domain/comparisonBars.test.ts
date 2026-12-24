import { describe, expect, it } from 'vitest';
import { comparisonBars, winnerOf } from './comparisonBars';

describe('comparisonBars', () => {
  it('draws the better side strong and the weaker side pale, scaled to the larger value', () => {
    expect(comparisonBars({ a: 25, b: 100, better: 'low' })).toEqual({ a: { share: 25, strong: true }, b: { share: 100, strong: false } });
    expect(comparisonBars({ a: 25, b: 100, better: 'high' })).toEqual({ a: { share: 25, strong: false }, b: { share: 100, strong: true } });
  });

  it('draws no side strong when neither is better', () => {
    for (const row of [
      { a: 32, b: 13, better: null },
      { a: 2, b: 2, better: 'low' },
    ] as const) {
      const bars = comparisonBars(row);
      expect([bars.a.strong, bars.b.strong]).toEqual([false, false]);
      expect(winnerOf(row)).toBeNull();
    }
  });

  it('draws empty bars when both values are nothing', () => {
    expect(comparisonBars({ a: 0, b: 0, better: 'low' }).a.share).toBe(0);
  });
});
