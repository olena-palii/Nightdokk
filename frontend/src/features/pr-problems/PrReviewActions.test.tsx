import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
  const show = (pr: PullRequestSummary) => render(<PrReviewActions pr={pr} base="main" blocks={[]} mode="full" onDecide={vi.fn()} />);
  show(ready);
  expect(approve()).toBeEnabled();
  cleanup();
  show({ ...ready, conflict: true });
  expect(approve()).not.toBeInTheDocument();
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

const show = (conflict: boolean, state: Partial<PullRequestSummary> = {}) => {
  const onDecide = vi.fn();
  render(<PrReviewActions pr={{ ...ready, conflict, ...state }} base="develop" blocks={[]} mode="details" onDecide={onDecide} />);
  return onDecide;
};

it('sends the conflict to be fixed without approving anything', () => {
  const onDecide = show(true);
  fireEvent.click(screen.getByRole('button', { name: 'Fix conflict' }));
  expect(onDecide).toHaveBeenCalledExactlyOnceWith({ kind: 'changes_requested', comment: 'Merge develop and resolve the conflict' });
});

it.each([
  [true, 'Merge develop and resolve the conflict.\nRename the column'],
  [false, 'Rename the column'],
])('resolves a conflict in the same round as your changes (conflict: %s)', (conflict, comment) => {
  const onDecide = show(conflict);
  fireEvent.change(screen.getByRole('textbox', { name: 'Review comment' }), { target: { value: 'Rename the column' } });
  fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
  expect(onDecide).toHaveBeenCalledExactlyOnceWith({ kind: 'changes_requested', comment });
});

it('asks for no conflict fix while the state of the pull request is unknown', () => {
  const onDecide = show(true, { unavailableReason: 'GitHub did not answer' });
  expect(screen.queryByRole('button', { name: 'Fix conflict' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Review comment' }), { target: { value: 'Rename the column' } });
  fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
  expect(onDecide).toHaveBeenCalledExactlyOnceWith({ kind: 'changes_requested', comment: 'Rename the column' });
});

it.each([
  [null, 'Fix conflict'],
  ['D' as const, 'Fix conflict with option D'],
])('names the option that the one-click fix sends along (selected: %s)', (selected, name) => {
  const blocks = run.review.blocks.map((block) => (block.kind === 'choices' ? { ...block, selected } : block));
  render(
    <PrototypeStoreProvider>
      <QuickDecision
        run={{ ...run, pr: { ...ready, conflict: true }, review: { ...run.review, blocks } }}
        tab="overview"
        onTabChange={vi.fn()}
      />
    </PrototypeStoreProvider>,
  );
  expect(screen.getByRole('button')).toHaveAccessibleName(name);
});
