import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

it('opens history inside Lab Statistics and respects the header project filter', () => {
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('button', { name: 'Statistics' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Project History' }));
  expect(window.location.hash).toBe('#/statistics/history');

  expect(screen.getByRole('heading', { name: 'Unify hover colors on secondary buttons' })).toBeVisible();

  const headerFilter = screen.getByRole('group', { name: 'Project filter' });
  fireEvent.click(within(headerFilter).getByRole('button', { name: 'OrbitAudio' }));
  expect(screen.getByRole('tab', { name: 'Timeline', selected: true })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Debounce rapid notification bursts' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Unify hover colors on secondary buttons' })).not.toBeInTheDocument();
});
