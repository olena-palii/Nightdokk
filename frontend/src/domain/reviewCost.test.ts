import { describe, expect, it } from 'vitest';
import { axisTicks, costBars, costsBySize, recentReviews, reviewerCosts, usualPeak, type PullRequestReview } from './reviewCost';

const review = (pullRequest: number, hour: number, changes: Partial<PullRequestReview> = {}): PullRequestReview => ({
  projectId: 'nightdokk',
  finishedAt: `2026-12-26T0${String(hour)}:00:00Z`,
  reviewer: 'helium',
  pullRequest,
  added: 8,
  removed: 2,
  files: 1,
  input: 100,
  cached: 800,
  output: 100,
  steps: 20,
  seconds: 60,
  areas: [],
  ...changes,
});

const REVIEWS = [
  review(7, 3, { reviewer: 'astra', input: 50, cached: 40, output: 10, steps: 5 }),
  review(8, 2, { input: 1100 }),
  review(7, 1),
];
const TOTAL = { measure: 'tokens', perLine: false } as const;

describe('costBars', () => {
  it('splits reviews into the first of each pull request and the repeats, oldest first', () => {
    const shown = (scope: 'all' | 'first' | 'repeat') => costBars(REVIEWS, { ...TOTAL, scope }).map((bar) => [bar.pullRequest, bar.value]);
    expect(shown('all')).toEqual([
      [7, 1000],
      [8, 2000],
      [7, 100],
    ]);
    expect(shown('first')).toEqual([
      [7, 1000],
      [8, 2000],
    ]);
    expect(shown('repeat')).toEqual([[7, 100]]);
  });

  it('adds up all reviews of a pull request by token type and names every model that reviewed it', () => {
    const bars = costBars(REVIEWS, { ...TOTAL, scope: 'pull-request' });
    expect(bars.map((each) => each.pullRequest)).toEqual([8, 7]);
    const bar = bars.at(-1);
    expect(bar).toMatchObject({
      pullRequest: 7,
      reviews: 2,
      reviewers: ['helium', 'astra'],
      value: 1100,
      parts: [
        { part: 'input', value: 150 },
        { part: 'cached', value: 840 },
        { part: 'output', value: 110 },
      ],
    });
  });

  it('divides by the changed lines and leaves out a change without any', () => {
    const empty = review(9, 4, { added: 0, removed: 0 });
    const bars = costBars([...REVIEWS, empty], { scope: 'all', measure: 'steps', perLine: true });
    expect(bars.map((bar) => bar.value)).toEqual([2, 2, 0.5]);
    expect(bars[0]?.used).toEqual({ input: 10, cached: 80, output: 10, steps: 2, seconds: 6 });
    expect(bars[0]).toMatchObject({ added: 8, removed: 2, files: 1 });
  });
});

it('counts the cost of a reviewer per review or per line of all the changes it reviewed', () => {
  const uneven = [...REVIEWS, review(9, 4, { added: 70, removed: 10, input: 2100 })];
  expect(reviewerCosts(uneven, { perLine: false })).toMatchObject([
    { reviewer: 'helium', reviews: 3, tokens: 2000 },
    { reviewer: 'astra', reviews: 1, tokens: 100 },
  ]);
  expect(reviewerCosts(uneven, { perLine: true })).toMatchObject([
    { reviewer: 'helium', tokens: 60, steps: 0.6, seconds: 1.8, lines: 100 },
    { reviewer: 'astra', tokens: 10, steps: 0.5, seconds: 6, lines: 10 },
  ]);
});

it('keeps the reviews of the last 30 days', () => {
  const days = ['2026-11-25T23:59:59Z', '2026-11-26T00:00:00Z', '2026-12-26T10:00:00Z'];
  const kept = recentReviews(
    days.map((finishedAt, index) => review(index, 0, { finishedAt })),
    '2026-12-26',
  );
  expect(kept.map((each) => each.finishedAt)).toEqual(days.slice(1));
});

it('fits the scale to the usual values and leaves out those several times larger', () => {
  expect(usualPeak([10, 11, 12, 13, 14])).toBe(14);
  expect(usualPeak([10, 12, 400, 14, 11, 90, 13, 30])).toBe(90);
  expect(usualPeak([10, 12, 400, 14, 11, 90, 13, 12, 10])).toBe(14);
});

it('ends the scale on a round number at or above the peak', () => {
  expect(axisTicks(17_419)).toEqual([0, 5000, 10_000, 15_000, 20_000]);
  expect(axisTicks(87)).toEqual([0, 25, 50, 75, 100]);
  expect(axisTicks(100)).toEqual([0, 25, 50, 75, 100]);
});

it('groups reviews by the size of the change, with 100 and 1000 lines in the middle', () => {
  const sized = [99, 100, 1000, 1001].map((lines, index) => review(index, index, { added: lines, removed: 0 }));
  const counts = costsBySize(sized, { perLine: false }).map(({ size, costs }) => [size, costs.map((cost) => cost.reviews)]);
  expect(counts).toEqual([
    ['small', [1]],
    ['medium', [2]],
    ['large', [1]],
  ]);
});
