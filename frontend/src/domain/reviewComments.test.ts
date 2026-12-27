import { describe, expect, it } from 'vitest';
import { commentCountBars, commentRows, commentSummary, type ReviewComments } from './reviewComments';
import type { PullRequestReview } from './reviewCost';

const review = (pullRequest: number, changes: Partial<PullRequestReview> = {}): PullRequestReview => ({
  projectId: 'nightdokk',
  finishedAt: '2026-12-26T01:00:00Z',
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

const entry = (pullRequest: number, changes: Partial<ReviewComments> = {}): ReviewComments => ({
  projectId: 'nightdokk',
  pullRequest,
  reviewer: 'helium',
  recordedAt: `2026-12-26T0${String(pullRequest)}:00:00Z`,
  fixed: 0,
  notFixed: 0,
  resolved: 0,
  open: 0,
  ...changes,
});

const REVIEWS = [
  review(7),
  review(7, { finishedAt: '2026-12-26T02:00:00Z' }),
  review(7, { reviewer: 'astra', cached: 0 }),
  review(7, { projectId: 'grand-capital', input: 9000 }),
  review(8, { finishedAt: '2026-12-26T03:00:00Z' }),
  review(9, { finishedAt: '2026-12-26T04:00:00Z' }),
];
const ENTRIES = [
  entry(7, { fixed: 3, notFixed: 1, resolved: 2, open: 2 }),
  entry(7, { reviewer: 'astra', fixed: 1 }),
  entry(8, { recordedAt: '2026-12-26T06:00:00Z' }),
];

describe('commentRows', () => {
  it('gives each model the tokens of its own reviews of that pull request, newest first', () => {
    const shown = commentRows(ENTRIES, REVIEWS).map((row) => [
      row.pullRequest,
      row.reviewer,
      row.comments,
      row.tokens,
      row.tokensPerComment,
    ]);
    expect(shown).toEqual([
      [7, 'helium', 8, 2000, 250],
      [7, 'astra', 1, 200, 200],
      [8, 'helium', 0, 1000, null],
    ]);
  });
});

describe('commentSummary', () => {
  it('counts only answered comments in the efficiency, and reviews without comments in the tokens', () => {
    expect(commentSummary(commentRows(ENTRIES, REVIEWS))).toEqual({
      comments: 9,
      tokens: 3200,
      fixed: 4,
      answered: 5,
      efficiency: 0.8,
      tokensPerComment: 3200 / 9,
    });
  });

  it('has no efficiency and no tokens per comment without comments', () => {
    expect(commentSummary(commentRows([entry(8)], REVIEWS))).toMatchObject({ efficiency: null, tokensPerComment: null });
  });
});

describe('commentCountBars', () => {
  it('has one bar per closed pull request, split by model, and leaves out one that is not closed', () => {
    expect(commentCountBars(ENTRIES, REVIEWS)).toMatchObject([
      {
        projectId: 'nightdokk',
        pullRequest: 7,
        value: 9,
        parts: [
          { part: 'helium', value: 8 },
          { part: 'astra', value: 1 },
        ],
      },
      { pullRequest: 8, value: 0, parts: [] },
    ]);
  });
});
