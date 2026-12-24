import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MergedPullRequest } from '@/domain/pullRequestInsights';
import { PullRequestInsights } from './PullRequestInsights';

const PRS: MergedPullRequest[] = [
  { projectId: 'p', number: 1, title: 'A', openedAt: '2026-12-13T08:00:00Z', mergedAt: '2026-12-13T10:00:00Z' },
  { projectId: 'p', number: 2, title: 'B', openedAt: '2026-12-12T09:00:00Z', mergedAt: '2026-12-12T15:00:00Z' },
  { projectId: 'p', number: 3, title: 'C', openedAt: '2026-11-02T09:00:00Z', mergedAt: '2026-11-03T09:00:00Z' },
];

describe('PullRequestInsights', () => {
  it('shows weeks first and compares the last two', () => {
    render(<PullRequestInsights pullRequests={PRS} />);
    expect(screen.getByText(/3 merged · median time to merge 6h/)).toBeInTheDocument();
    const throughput = within(screen.getByRole('region', { name: 'Pull request throughput' }));
    expect(throughput.getAllByRole('listitem')).toHaveLength(12);
    expect(throughput.getByText('This week 2 · +2 vs previous week')).toBeInTheDocument();
    const time = within(screen.getByRole('region', { name: 'Median time to merge' }));
    expect(time.getByText('This week 4h')).toBeInTheDocument();
  });

  it('switches to days and months, and marks days without merges', () => {
    render(<PullRequestInsights pullRequests={PRS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));
    const time = within(screen.getByRole('region', { name: 'Median time to merge' }));
    expect(time.getAllByRole('listitem')).toHaveLength(14);
    expect(time.getByText('Today 2h · yesterday 6h')).toBeInTheDocument();
    expect(time.getByLabelText('2026-12-11 · No merges')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    const throughput = within(screen.getByRole('region', { name: 'Pull request throughput' }));
    expect(throughput.getByText('This month so far 2 · +1 vs previous month')).toBeInTheDocument();
  });

  it('explains an empty project', () => {
    render(<PullRequestInsights pullRequests={[]} />);
    expect(screen.getByText(/No merged pull requests yet/)).toBeInTheDocument();
  });
});
