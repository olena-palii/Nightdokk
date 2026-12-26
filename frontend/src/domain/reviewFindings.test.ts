import { expect, it } from 'vitest';
import type { PullRequestReview } from './reviewCost';
import { busiestReviewer, reviewFindings } from './reviewFindings';

const review = (pullRequest: number, changes: Partial<PullRequestReview>): PullRequestReview => ({
  projectId: 'nightdokk',
  finishedAt: '2026-12-26T10:00:00Z',
  reviewer: 'helium',
  pullRequest,
  added: 10,
  removed: 0,
  files: 1,
  input: 100,
  cached: 0,
  output: 0,
  steps: 1,
  seconds: 1,
  areas: [],
  ...changes,
});

const REVIEWS = [
  ...[1, 2, 3, 4, 5].map((number) => review(number, { areas: ['docs'] })),
  review(6, { added: 2000, input: 400, areas: ['backend', 'docs'] }),
  review(6, { added: 2000, input: 400, areas: ['backend', 'docs'] }),
  review(1, { reviewer: 'astra', input: 20, areas: ['docs'] }),
];

it('ranks models, sizes and areas from the costliest and names those with few reviews', () => {
  const found = Object.fromEntries(reviewFindings(REVIEWS).map((each) => [each.topic, each]));
  expect(found.model?.ranked.map(({ group, value }) => [group, value])).toEqual([
    ['helium', 1300 / 7],
    ['astra', 20],
  ]);
  expect(found.model?.few).toEqual(['astra']);
  expect(found['size-line']?.ranked.map(({ group, value }) => [group, value])).toEqual([
    ['small', 10],
    ['large', 0.2],
  ]);
  expect(found['size-review']).toMatchObject({ times: 4, clear: true, few: ['large'] });
  expect(found['size-reviews']?.ranked.map(({ group, value }) => [group, value])).toEqual([
    ['large', 2],
    ['small', 1.2],
  ]);
  expect(found.area?.ranked.map(({ group, value }) => [group, value])).toEqual([
    ['backend', 800],
    ['docs', 220],
  ]);
});

it('names a group with few reviews also when it ranks in the middle', () => {
  const sized = (from: number, count: number, added: number) =>
    Array.from({ length: count }, (_, place) => review(from + place, { added }));
  const found = reviewFindings([...sized(1, 5, 10), ...sized(11, 2, 500), ...sized(21, 5, 2000)]);
  const perLine = found.find(({ topic }) => topic === 'size-line');
  expect(perLine?.ranked.map(({ group }) => group)).toEqual(['small', 'medium', 'large']);
  expect(perLine?.few).toEqual(['medium']);
});

it('compares nothing when there is one group, and calls a small difference unclear', () => {
  expect(reviewFindings([])).toEqual([]);
  expect(reviewFindings([review(1, {})])).toEqual([]);
  const near = [review(1, { input: 105 }), review(2, { reviewer: 'astra' })];
  expect(reviewFindings(near)).toMatchObject([{ topic: 'model', clear: false }]);
});

it('takes the sizes from the model with the most reviews', () => {
  expect(busiestReviewer(REVIEWS)).toBe('helium');
  expect(busiestReviewer([review(1, {}), review(2, { reviewer: 'astra' }), review(3, { reviewer: 'astra' })])).toBe('astra');
});
