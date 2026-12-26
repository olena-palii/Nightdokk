import { cleanup, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PullRequestSummary } from '@/domain/types';
import { QuickDecision } from '@/features/quick-decision/QuickDecision';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { PrReviewActions } from './PrReviewActions';

const run = INITIAL_RUNS.find((item) => item.id === 'run-115');
if (!run?.pr) throw new Error('Missing the pull request of run-115');
const ready: PullRequestSummary = { ...run.pr, state: 'open', review: 'awaiting_you', conflict: false, unavailableReason: null };
const approve = () => screen.queryByRole('button', { name: 'Approve & merge' });

it('does not let you merge a pull request with a conflict from the review form', () => {
  const show = (pr: PullRequestSummary) => render(<PrReviewActions pr={pr} blocks={[]} mode="full" onDecide={vi.fn()} />);
  show(ready);
  expect(approve()).toBeEnabled();
  cleanup();
  show({ ...ready, conflict: true });
  expect(approve()).toBeDisabled();
});

it('offers no merge in the decision bar while the pull request has a conflict', () => {
  const show = (pr: PullRequestSummary) =>
    render(
      <PrototypeStoreProvider>
        <QuickDecision run={{ ...run, pr }} tab="overview" onTabChange={vi.fn()} />
      </PrototypeStoreProvider>,
    );
  show(ready);
  expect(approve()).toBeEnabled();
  cleanup();
  show({ ...ready, conflict: true });
  expect(approve()).not.toBeInTheDocument();
});
