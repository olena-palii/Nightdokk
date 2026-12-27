import fc from 'fast-check';
import { expect, it } from 'vitest';
import { commentCountBars, commentRows, commentSummary, type ReviewComments } from './reviewComments';
import type { PullRequestReview } from './reviewCost';

const count = fc.nat({ max: 50 });
const who = { reviewer: fc.constantFrom('helium' as const, 'astra' as const), pullRequest: fc.integer({ min: 1, max: 5 }) };
const minute = fc.nat({ max: 59 }).map((value) => `2026-12-26T10:${String(value).padStart(2, '0')}:00Z`);
const closed: fc.Arbitrary<ReviewComments[]> = fc.uniqueArray(
  fc.record({
    projectId: fc.constant('nightdokk'),
    ...who,
    recordedAt: minute,
    fixed: count,
    notFixed: count,
    resolved: count,
    open: count,
  }),
  { maxLength: 10, selector: ({ reviewer, pullRequest }) => `${reviewer}${String(pullRequest)}` },
);
const reviewsOf = (entries: readonly ReviewComments[]): PullRequestReview[] =>
  entries.map(({ projectId, reviewer, pullRequest, recordedAt }) => ({
    projectId,
    reviewer,
    pullRequest,
    finishedAt: recordedAt,
    added: 1,
    removed: 0,
    files: 1,
    input: 10,
    cached: 20,
    output: 30,
    steps: 1,
    seconds: 1,
    areas: [],
  }));

it('counts every comment once in the bars, the table and the summary', () => {
  fc.assert(
    fc.property(closed, (entries) => {
      const all = entries.reduce((sum, { fixed, notFixed, resolved, open }) => sum + fixed + notFixed + resolved + open, 0);
      const reviews = reviewsOf(entries);
      const rows = commentRows(entries, reviews);
      expect(rows).toHaveLength(entries.length);
      expect(rows.reduce((sum, row) => sum + row.comments, 0)).toBe(all);
      expect(commentCountBars(entries, reviews).reduce((sum, bar) => sum + bar.value, 0)).toBe(all);
      expect(commentSummary(rows)).toMatchObject({ comments: all, tokens: 60 * entries.length });
    }),
  );
});

it('keeps the efficiency between nothing and everything, and unknown without answers', () => {
  fc.assert(
    fc.property(closed, (entries) => {
      const { efficiency, answered } = commentSummary(commentRows(entries, []));
      expect(efficiency === null).toBe(answered === 0);
      expect(efficiency ?? 0).toBeGreaterThanOrEqual(0);
      expect(efficiency ?? 0).toBeLessThanOrEqual(1);
    }),
  );
});
