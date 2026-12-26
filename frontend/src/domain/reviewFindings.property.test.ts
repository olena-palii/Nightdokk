import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { PullRequestReview } from './reviewCost';
import { reviewFindings } from './reviewFindings';

const reviews: fc.Arbitrary<PullRequestReview[]> = fc.array(
  fc.record({
    projectId: fc.constantFrom('nightdokk', 'grand-capital'),
    finishedAt: fc.constant('2026-12-26T10:00:00Z'),
    reviewer: fc.constantFrom('helium' as const, 'astra' as const),
    pullRequest: fc.integer({ min: 1, max: 6 }),
    added: fc.nat({ max: 2000 }),
    removed: fc.nat({ max: 200 }),
    files: fc.constant(1),
    input: fc.nat({ max: 1_000_000 }),
    cached: fc.nat({ max: 1_000_000 }),
    output: fc.nat({ max: 1_000_000 }),
    steps: fc.constant(1),
    seconds: fc.constant(1),
    areas: fc.subarray(['docs' as const, 'backend' as const, 'ui' as const]),
  }),
  { maxLength: 30 },
);

it('ranks at least two different groups from the largest value and names each one with few reviews', () => {
  fc.assert(
    fc.property(reviews, (all) => {
      for (const { ranked, times, few } of reviewFindings(all)) {
        const values = ranked.map((entry) => entry.value);
        expect(new Set(ranked.map((entry) => entry.group)).size).toBe(ranked.length);
        expect(ranked.length).toBeGreaterThanOrEqual(2);
        expect(values).toEqual([...values].sort((a, b) => b - a));
        expect(values.every((value) => Number.isFinite(value) && value > 0)).toBe(true);
        expect(times).toBeGreaterThanOrEqual(1);
        expect(few).toEqual(ranked.filter((entry) => entry.reviews < 5).map((entry) => entry.group));
      }
    }),
  );
});
