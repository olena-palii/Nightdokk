import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { runCounts } from '@/domain/runCounts';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeApp } from '@/prototype/PrototypeShell';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

it('shows the same counts on the Agents page, in the mast and on Statistics', () => {
  const counts = runCounts(INITIAL_RUNS);
  expect(counts.listed).toBe(counts.working);

  window.location.hash = '#/agents/orchestrators';
  render(<PrototypeApp />);
  const onTabs = [/^Requests/, /^Ready for review/, /^Running/, /^Done/].map((name) =>
    Number(/\d+$/.exec(screen.getByRole('tab', { name }).textContent)?.[0]),
  );
  expect(onTabs.reduce((sum, count) => sum + count, 0)).toBe(counts.listed);
  cleanup();

  window.location.hash = '#/statistics/overview';
  render(<PrototypeApp />);
  expect(screen.getByText('34 runs in the last 7 days')).toBeVisible();
  const trend = within(screen.getByRole('group', { name: /Is this week better/ }));
  fireEvent.click(trend.getByRole('button', { name: 'Day' }));
  expect(screen.getByText(`${String(counts.working)} runs of all time`)).toBeVisible();
  expect(screen.getByText(`${String(counts.running)} running`)).toBeVisible();
});
