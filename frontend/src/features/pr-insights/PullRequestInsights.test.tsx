import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MergedPullRequest } from '@/domain/pullRequestInsights';
import { PullRequestInsights } from './PullRequestInsights';

const PRS: MergedPullRequest[] = [
  { projectId: 'p', number: 1, title: 'A', openedAt: '2026-12-13T08:00:00Z', mergedAt: '2026-12-13T10:00:00Z' },
  { projectId: 'p', number: 2, title: 'B', openedAt: '2026-12-12T09:00:00Z', mergedAt: '2026-12-12T15:00:00Z' },
  { projectId: 'p', number: 3, title: 'C', openedAt: '2026-11-02T09:00:00Z', mergedAt: '2026-11-03T09:00:00Z' },
];

describe('PullRequestInsights', () => {
  it('shows weeks, one card per chart with its median', () => {
    render(<PullRequestInsights pullRequests={PRS} period="week" onPeriodChange={() => {}} />);
    const throughput = within(screen.getByRole('region', { name: 'Pull request throughput' }));
    expect(throughput.getAllByRole('listitem')).toHaveLength(12);
    expect(throughput.getByLabelText('2026-12-07 – 2026-12-13 · 2')).toBeInTheDocument();
    expect(throughput.getByText('Median 0')).toBeInTheDocument();
    const time = within(screen.getByRole('region', { name: 'Median time to merge' }));
    expect(time.getByLabelText('2026-12-07 – 2026-12-13 · 4h')).toBeInTheDocument();
    expect(time.getByText('Median 6h')).toBeInTheDocument();
  });

  it('shows days and months, and marks days without merges', () => {
    const { rerender } = render(<PullRequestInsights pullRequests={PRS} period="day" onPeriodChange={() => {}} />);
    const time = within(screen.getByRole('region', { name: 'Median time to merge' }));
    expect(time.getAllByRole('listitem')).toHaveLength(14);
    expect(time.getByLabelText('2026-12-13 · 2h')).toBeInTheDocument();
    expect(time.getByText('Median 4h')).toBeInTheDocument();
    expect(time.getByLabelText('2026-12-11 · No merges')).toBeInTheDocument();

    rerender(<PullRequestInsights pullRequests={PRS} period="month" onPeriodChange={() => {}} />);
    const throughput = within(screen.getByRole('region', { name: 'Pull request throughput' }));
    expect(throughput.getByLabelText('2026-12-01 – 2026-12-13 · 2')).toBeInTheDocument();
  });

  it('explains an empty project', () => {
    render(<PullRequestInsights pullRequests={[]} period="week" onPeriodChange={() => {}} />);
    expect(screen.getByText(/No merged pull requests yet/)).toBeInTheDocument();
  });
});
