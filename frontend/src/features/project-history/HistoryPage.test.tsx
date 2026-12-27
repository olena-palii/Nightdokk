import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

function mergedInChart(): number {
  const bars = within(screen.getByRole('region', { name: 'Pull request throughput' })).getAllByRole('listitem');
  return bars.reduce((sum, bar) => sum + Number(bar.getAttribute('aria-label')?.split(' · ')[1]), 0);
}

it('counts only the merged pull requests of the project chosen in the header', () => {
  window.location.hash = '#/statistics/overview';
  render(<PrototypeApp />);
  expect(mergedInChart()).toBe(190);
  fireEvent.click(within(screen.getByRole('group', { name: 'Project filter' })).getByRole('button', { name: 'OrbitAudio' }));
  expect(mergedInChart()).toBe(47);
});

it('opens history inside Lab Statistics and respects the header project filter', () => {
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('button', { name: 'Statistics' }));
  fireEvent.click(screen.getByRole('tab', { name: 'History' }));
  expect(window.location.hash).toBe('#/statistics/history');

  expect(screen.getByRole('heading', { name: 'Unify hover colors on secondary buttons' })).toBeVisible();

  const headerFilter = screen.getByRole('group', { name: 'Project filter' });
  fireEvent.click(within(headerFilter).getByRole('button', { name: 'OrbitAudio' }));
  expect(screen.getByRole('heading', { name: 'Debounce rapid notification bursts' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Unify hover colors on secondary buttons' })).not.toBeInTheDocument();
});
