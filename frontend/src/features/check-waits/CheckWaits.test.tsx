import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { CheckWait } from '@/domain/checkWaits';
import type { InsightPeriod } from '@/domain/pullRequestInsights';
import { PrototypeStoreProvider } from '@/prototype/store';
import { CheckWaits } from './CheckWaits';

const pushes = (area: 'ui' | 'backend', minutes: number): CheckWait[] =>
  ['2026-12-11', '2026-12-12', '2026-12-13'].map((day, index) => ({
    projectId: 'nightdokk',
    pullRequest: (area === 'ui' ? 100 : 200) + index,
    pushedAt: `${day}T10:00:00Z`,
    areas: [area],
    minutes,
  }));

const blockOf = (waits: CheckWait[], period: InsightPeriod = 'week') => (
  <PrototypeStoreProvider>
    <CheckWaits waits={waits} period={period} onPeriodChange={() => {}} />
  </PrototypeStoreProvider>
);

const renderWaits = (waits: CheckWait[]) => render(blockOf(waits));

it('marks only the area of a project whose checks take too long', () => {
  renderWaits([...pushes('backend', 6), ...pushes('ui', 14)]);
  const project = within(screen.getByRole('list', { name: 'CI wait in Nightdokk' }));
  const ui = project.getByRole('listitem', { name: 'ui' });
  expect(ui).toHaveTextContent('14m');
  expect(ui).toHaveTextContent('too long');
  const backend = project.getByRole('listitem', { name: 'backend' });
  expect(backend).toHaveTextContent('6m');
  expect(backend).not.toHaveTextContent('too long');
});

it('says when there were no checks', () => {
  renderWaits([]);
  expect(screen.getByText('No CI checks in the last 7 days.')).toBeInTheDocument();
});

it('shows the wait of each pull request, and the switch keeps those that touch the chosen area', () => {
  renderWaits([...pushes('backend', 6), ...pushes('ui', 14)]);
  const bars = () =>
    within(screen.getByRole('region', { name: 'CI wait by pull request' }))
      .getAllByRole('button', { name: /^Pull request #/ })
      .map((bar) => /#\d+/.exec(bar.getAttribute('aria-label') ?? '')?.[0]);
  expect(bars()).toEqual(['#200', '#100', '#201', '#101', '#202', '#102']);
  fireEvent.click(within(screen.getByRole('group', { name: 'Area' })).getByRole('button', { name: 'ui' }));
  expect(bars()).toEqual(['#100', '#101', '#102']);
  expect(screen.getByRole('button', { name: /^Pull request #102:.*Average wait 14m/ })).toBeInTheDocument();
});

it('keeps the history of pull requests when nothing was pushed in the last 7 days', () => {
  renderWaits(pushes('ui', 14).map((wait) => ({ ...wait, pushedAt: '2026-11-20T10:00:00Z' })));
  expect(screen.getByText('No CI checks in the last 7 days.')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^Pull request #/ })).toHaveLength(3);
});

it('counts today, the last 7 days or the last 30 days', () => {
  const [first, ...rest] = pushes('ui', 6);
  if (!first) throw new Error('No push');
  const waits = [...rest, { ...first, pushedAt: '2026-11-20T10:00:00Z', minutes: 60 }];
  const { rerender } = renderWaits(waits);
  const time = () => screen.getByRole('listitem', { name: 'ui' }).querySelector('b')?.textContent;
  expect(time()).toBe('6m');
  rerender(blockOf(waits, 'month'));
  expect(time()).toBe('24m too long');
  expect(screen.getByText(/in the last 30 days, and the change from the 30 before/)).toBeInTheDocument();
  rerender(blockOf(waits, 'day'));
  expect(screen.getByRole('listitem', { name: 'ui' })).toHaveAttribute('title', '1 push');
});
