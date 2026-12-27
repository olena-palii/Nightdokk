import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import type { PullRequestSummary, Run } from '@/domain/types';
import { QuickDecision } from '@/features/quick-decision/QuickDecision';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useRunsStore, type PrDecision } from '@/store/runs';
import { PrReviewActions } from './PrReviewActions';
import { useReviewDraft } from './useReviewDraft';

const run = INITIAL_RUNS.find((item) => item.id === 'run-115');
if (!run?.pr) throw new Error('Missing the pull request of run-115');
const ready: PullRequestSummary = { ...run.pr, state: 'open', review: 'awaiting_you', conflict: false, unavailableReason: null };
const approve = () => screen.queryByRole('button', { name: 'Approve & merge' });

function Form({
  pr,
  base = 'main',
  mode = 'details',
  onDecide = vi.fn(),
}: {
  pr: PullRequestSummary;
  base?: string;
  mode?: 'details' | 'full';
  onDecide?: (decision: PrDecision) => void;
}) {
  const [comment, setComment] = useState('');
  return <PrReviewActions pr={pr} base={base} blocks={[]} mode={mode} comment={comment} onCommentChange={setComment} onDecide={onDecide} />;
}

function Bar({ shown }: { shown: Run }) {
  const review = useReviewDraft(shown.id);
  const { runs } = useRunsStore();
  return (
    <>
      <QuickDecision run={shown} review={review} tab="overview" onTabChange={vi.fn()} />
      <input aria-label="Draft" value={review.comment} onChange={(event) => review.setComment(event.target.value)} />
      <output>{runs.find(({ id }) => id === shown.id)?.loops.at(-1)?.reason}</output>
    </>
  );
}

const showBar = (shown: Run) =>
  render(
    <PrototypeStoreProvider>
      <Bar shown={shown} />
    </PrototypeStoreProvider>,
  );

it('does not let you merge a pull request with a conflict from the review form', () => {
  const show = (pr: PullRequestSummary) => render(<Form pr={pr} mode="full" />);
  show(ready);
  expect(approve()).toBeEnabled();
  cleanup();
  show({ ...ready, conflict: true });
  expect(approve()).not.toBeInTheDocument();
});

it('offers no merge in the decision bar while the pull request has a conflict', () => {
  const show = (pr: PullRequestSummary) => showBar({ ...run, pr });
  show(ready);
  expect(approve()).toBeEnabled();
  cleanup();
  show({ ...ready, conflict: true });
  expect(approve()).not.toBeInTheDocument();
});

const show = (conflict: boolean, state: Partial<PullRequestSummary> = {}) => {
  const onDecide = vi.fn();
  render(<Form pr={{ ...ready, conflict, ...state }} base="develop" onDecide={onDecide} />);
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
  [null, '', 'Fix conflict', 'Merge main and resolve the conflict'],
  ['D' as const, '', 'Fix conflict with option D', 'Merge main and resolve the conflict. Choose a transfer layout — D · Amount first'],
  [null, 'Rename the column', 'Fix conflict with your comment', 'Merge main and resolve the conflict. Rename the column'],
  [
    'D' as const,
    'Rename the column',
    'Fix conflict with option D and your comment',
    'Merge main and resolve the conflict. Choose a transfer layout — D · Amount first Rename the column',
  ],
])('names and sends what goes along with the one-click fix (selected: %s, comment: "%s")', (selected, comment, name, sent) => {
  const blocks = run.review.blocks.map((block) => (block.kind === 'choices' ? { ...block, selected } : block));
  showBar({ ...run, pr: { ...ready, conflict: true }, review: { ...run.review, blocks } });
  const draft = screen.getByRole('textbox', { name: 'Draft' });
  fireEvent.change(draft, { target: { value: comment } });
  fireEvent.click(screen.getByRole('button', { name }));
  expect(screen.getByRole('status').textContent.replaceAll('\n', ' ')).toBe(sent);
  expect(draft).toHaveValue('');
});
