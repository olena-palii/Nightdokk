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

it('opens Project history from the menu and respects the header project filter', () => {
  window.location.hash = '#/statistics/overview';
  render(<PrototypeApp />);
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Project history' }));
  expect(window.location.hash).toBe('#/history');
  expect(screen.getByRole('heading', { name: 'Unify hover colors on secondary buttons' })).toBeVisible();

  const headerFilter = screen.getByRole('group', { name: 'Project filter' });
  fireEvent.click(within(headerFilter).getByRole('button', { name: 'OrbitAudio' }));
  expect(screen.getByRole('heading', { name: 'Debounce rapid notification bursts' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Unify hover colors on secondary buttons' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Rollback/ })).not.toBeInTheDocument();
});

it('leads the old address of the Statistics tab to the page, with the chat of the project lead', () => {
  window.location.hash = '#/statistics/history';
  render(<PrototypeApp />);
  expect(screen.getByRole('heading', { level: 1, name: 'Project history' })).toBeVisible();
  expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByRole('tablist', { name: 'Statistics sections' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Nightdokk lead/ })).toBeVisible();
});
