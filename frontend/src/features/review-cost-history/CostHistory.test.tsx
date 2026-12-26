import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { PullRequestReview } from '@/domain/reviewCost';
import { CostHistory } from './CostHistory';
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
    return { chart, bars: within(chart).getAllByRole('button', { name: /^Pull request #/ }) };
  });
};

it('shows only the latest 100 bars and names the limit', () => {
  for (const { chart, bars } of renderCharts(1234)) {
    expect(bars).toHaveLength(100);
    expect(bars[0]).toHaveAccessibleName(/^Pull request #1135:/);
    expect(bars.at(-1)).toHaveAccessibleName(/^Pull request #1234:/);
    expect(chart).toHaveTextContent('Up to the latest 100.');
  }
});

it('shows all bars when there are no more than 100, and still names the limit', () => {
  for (const { chart, bars } of renderCharts(100)) {
    expect(bars).toHaveLength(100);
    expect(chart).toHaveTextContent('Up to the latest 100.');
  }
});
