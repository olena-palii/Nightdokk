import { cleanup, render, screen } from '@testing-library/react';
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
  expect(screen.getByRole('tab', { name: /^Sessions/ })).toHaveTextContent(String(counts.sessions));
  cleanup();

  window.location.hash = '#/statistics/efficiency';
  render(<PrototypeApp />);
  expect(
    screen.getByText(`${String(counts.working)} runs, ${String(counts.finished)} of them finished in the selected projects.`),
  ).toBeVisible();
  expect(screen.getByText(`${String(counts.running)} running`)).toBeVisible();
});
