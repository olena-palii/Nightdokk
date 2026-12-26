import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  axisTicks,
  costBars,
  costsBySize,
  reviewCountBars,
  reviewerCosts,
  reviewTokens,
  usualPeak,
  type PullRequestReview,
} from './reviewCost';

const count = fc.nat({ max: 3_000_000 });
const reviews: fc.Arbitrary<PullRequestReview[]> = fc
  .array(
    fc.record({
      projectId: fc.constantFrom('nightdokk', 'grandcapital'),
      reviewer: fc.constantFrom('helium' as const, 'astra' as const),
      pullRequest: fc.integer({ min: 1, max: 5 }),
      added: fc.nat({ max: 2000 }),
      removed: fc.nat({ max: 2000 }),
      files: fc.integer({ min: 1, max: 50 }),
      input: count,
      cached: count,
      output: count,
      steps: fc.integer({ min: 1, max: 100 }),
      seconds: fc.nat({ max: 600 }),
      areas: fc.subarray(['docs' as const, 'backend' as const, 'ui' as const]),
      minute: fc.nat({ max: 59 }),
    }),
    { maxLength: 30 },
  )
  .map((rows) => rows.map(({ minute, ...row }) => ({ ...row, finishedAt: `2026-12-26T10:${String(minute).padStart(2, '0')}:00Z` })));
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

describe('review cost', () => {
  it('counts every token once, however the reviews are split into bars', () => {
    fc.assert(
      fc.property(reviews, (all) => {
        const tokens = sum(all.map(reviewTokens));
        const barsOf = (scope: 'all' | 'first' | 'repeat' | 'pull-request') => costBars(all, { scope, measure: 'tokens', perLine: false });
        const valueOf = (scope: Parameters<typeof barsOf>[0]) => sum(barsOf(scope).map((bar) => bar.value));
        expect(valueOf('all')).toBe(tokens);
        expect(valueOf('pull-request')).toBe(tokens);
        expect(valueOf('first') + valueOf('repeat')).toBe(tokens);
        const changes = new Set(all.map((review) => `${review.projectId}#${String(review.pullRequest)}`)).size;
        expect(barsOf('first')).toHaveLength(changes);
        expect(barsOf('pull-request')).toHaveLength(changes);
      }),
    );
  });

  it('shows the bars oldest first by the time they show', () => {
    fc.assert(
      fc.property(
        reviews,
        fc.constantFrom('all' as const, 'first' as const, 'repeat' as const, 'pull-request' as const),
        fc.boolean(),
        (all, scope, perLine) => {
          const times = costBars(all, { scope, measure: 'steps', perLine }).map((bar) => bar.finishedAt);
          expect(times).toEqual([...times].sort());
        },
      ),
    );
  });

  it('counts every review once, under its own model', () => {
    fc.assert(
      fc.property(reviews, (all) => {
        const bars = reviewCountBars(all);
        expect(sum(bars.map((bar) => bar.value))).toBe(all.length);
        for (const reviewer of ['helium', 'astra'] as const) {
          const counted = bars.flatMap(({ parts }) => parts.filter(({ part }) => part === reviewer).map(({ value }) => value));
          expect(sum(counted)).toBe(all.filter((review) => review.reviewer === reviewer).length);
        }
      }),
    );
  });

  it('puts every review in exactly one size and under its own model', () => {
    fc.assert(
      fc.property(reviews, fc.boolean(), (all, perLine) => {
        const sized = costsBySize(all, { perLine }).flatMap(({ costs }) => costs);
        for (const { reviewer, reviews: own } of reviewerCosts(all, { perLine })) {
          expect(own).toBe(all.filter((review) => review.reviewer === reviewer).length);
          expect(sum(sized.filter((cost) => cost.reviewer === reviewer).map((cost) => cost.reviews))).toBe(own);
        }
        expect(sum(sized.map((cost) => cost.reviews))).toBe(all.length);
      }),
    );
  });
});

describe('the scale', () => {
  const values = fc.array(fc.double({ min: 0.001, max: 5_000_000, noNaN: true }), { minLength: 1, maxLength: 40 });

  it('cuts at most the upper quarter of the bars', () => {
    fc.assert(
      fc.property(values, (all) => {
        const peak = usualPeak(all);
        expect(all).toContain(peak);
        expect(all.filter((value) => value > peak).length).toBeLessThanOrEqual(Math.ceil(all.length / 4));
      }),
    );
  });

  it('counts whole things in whole steps', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), (peak) => {
        const ticks = axisTicks(peak, { whole: true });
        expect(ticks.length).toBeGreaterThanOrEqual(2);
        expect(ticks.every(Number.isInteger)).toBe(true);
        expect(ticks.at(-1)).toBeGreaterThanOrEqual(peak);
      }),
    );
  });

  it('starts at zero, rises in 2 to 5 equal steps and covers the peak', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.001, max: 5_000_000, noNaN: true }), (peak) => {
        const ticks = axisTicks(peak);
        const [zero, step = 0] = ticks;
        expect(zero).toBe(0);
        expect(ticks.length).toBeGreaterThanOrEqual(3);
        expect(ticks.length).toBeLessThanOrEqual(6);
        ticks.forEach((tick, index) => expect(tick).toBeCloseTo(index * step, 6));
        expect((ticks.at(-1) ?? 0) * (1 + 1e-6)).toBeGreaterThanOrEqual(peak);
      }),
    );
  });
});
