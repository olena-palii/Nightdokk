import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { commentCountBars } from '@/domain/reviewComments';
import type { PullRequestReview } from '@/domain/reviewCost';
import { CostHistory } from './CostHistory';
import { ModelCounts } from './ModelCounts';
import { ReviewCounts } from './ReviewCounts';

const reviewsOf = (count: number): PullRequestReview[] =>
  Array.from({ length: count }, (_, index) => ({
    projectId: 'nightdokk',
    finishedAt: new Date(Date.UTC(2026, 0, 1, index)).toISOString(),
    reviewer: 'helium',
    pullRequest: index + 1,
    added: 10,
    removed: 0,
    files: 1,
    input: 100,
    cached: 100,
    output: 100,
    steps: 5,
    seconds: 60,
    areas: [],
  }));

const renderCharts = (count: number) => {
  const reviews = reviewsOf(count);
  render(
    <>
      <CostHistory title="Steps" note="Steps." reviews={reviews} scope="all" measure="steps" />
      <ReviewCounts reviews={reviews} />
    </>,
  );
  return ['Steps', 'Number of reviews'].map((title) => {
    const chart = screen.getByRole('region', { name: title });
    return { chart, bars: within(chart).getAllByRole('button', { name: /^PR #/ }) };
  });
};

it('shows only the latest 100 bars and names the limit', () => {
  for (const { chart, bars } of renderCharts(1234)) {
    expect(bars).toHaveLength(100);
    expect(bars[0]).toHaveAccessibleName(/^PR #1135:/);
    expect(bars.at(-1)).toHaveAccessibleName(/^PR #1234:/);
    expect(chart).toHaveTextContent('Up to the latest 100.');
  }
});

it('shows all bars when there are no more than 100, and still names the limit', () => {
  for (const { chart, bars } of renderCharts(100)) {
    expect(bars).toHaveLength(100);
    expect(chart).toHaveTextContent('Up to the latest 100.');
  }
});

it('keeps a scale above zero when no pull request has a comment', () => {
  const none = {
    projectId: 'nightdokk',
    reviewer: 'helium',
    recordedAt: '2026-01-02T00:00:00Z',
    fixed: 0,
    notFixed: 0,
    resolved: 0,
    open: 0,
  };
  const bars = commentCountBars([{ ...none, reviewer: 'helium', pullRequest: 1 }], reviewsOf(1));
  render(<ModelCounts title="Number of comments" note="Comments." counted="comment" bars={bars} />);
  const chart = within(screen.getByRole('region', { name: 'Number of comments' }));
  expect(chart.getByRole('button', { name: /^PR #1:.*Together 0 comments/ })).toBeVisible();
  expect(chart.getByText('1')).toBeVisible();
});
