import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { workingRuns } from '@/domain/runCounts';
import type { Run } from '@/domain/types';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ProfileCards } from './ProfileCards';

function show(runs: readonly Run[]) {
  render(
    <PrototypeStoreProvider>
      <ProfileCards runs={runs} />
    </PrototypeStoreProvider>,
  );
}

beforeEach(() => window.localStorage.clear());

it('gives each profile that launched runs one card under its own name', () => {
  show(workingRuns(INITIAL_RUNS));
  const titles = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
  expect([...titles].sort()).toEqual(['Double review', 'Low cost', 'Standard']);
});

it('crowns the card of the leading profile and puts two picked profiles on one radar', () => {
  show(workingRuns(INITIAL_RUNS));
  const crowned = screen.getAllByRole('article').filter((card) => card.querySelector('[data-emoji="👑"]'));
  expect(crowned.map((card) => card.getAttribute('aria-label'))).toEqual(['Low cost, rank 1']);
  const [first, second] = screen.getAllByRole('button', { name: 'Compare' });
  if (!first || !second) throw new Error('Expected two scored cards');
  fireEvent.click(first);
  expect(screen.getByText(/Pick one more card/)).toBeVisible();
  fireEvent.click(second);
  const pair = screen.getByRole('region', { name: 'Low cost against Standard' });
  expect(within(pair).getByRole('img', { name: /on one radar/ })).toBeVisible();
  expect(within(pair).getByText(/is ahead on|Even:/)).toBeVisible();
});

it('gives a profile with too few finished runs a card without a score', () => {
  const finished = workingRuns(INITIAL_RUNS).filter((run) => run.profile === 'Low cost' && run.status.state === 'completed');
  show(finished.slice(0, 2));
  expect(within(screen.getByRole('article', { name: 'Low cost' })).getByText(/needs 3 to get a score/)).toBeVisible();
});

it('explains how the score is counted only in a hint', () => {
  show(workingRuns(INITIAL_RUNS));
  expect(screen.queryByText(/Score is the mean/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'How the score is counted' }));
  const note = screen.getByRole('note', { name: 'How the score is counted' });
  for (const axis of ['No asks', 'Limits', 'Checks', 'Agent review', 'Your review']) expect(within(note).getByText(axis)).toBeVisible();
});
