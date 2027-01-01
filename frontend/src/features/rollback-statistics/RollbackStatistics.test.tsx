import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

beforeEach(() => {
  window.location.hash = '#/history/rollbacks';
});

const page = () => screen.getByRole('region', { name: 'Project history' });
const bar = (name: RegExp) => within(page()).getByRole('img', { name });

it('counts the changes, the profiles and the latest rollbacks from the history', () => {
  render(<PrototypeApp />);
  expect(within(page()).getByText('18 changes merged in the last 7 days, 7 in the 7 days before')).toBeVisible();
  expect(within(page()).getByText('17 points worse')).toBeVisible();
  expect(bar(/^Standard:/)).toHaveAccessibleName('Standard: 12 stay, 2 rolled back');
  expect(within(page()).getByRole('link', { name: /Group the alerts of one run/ })).toHaveTextContent(
    'Rolled back by the lead, 9 December. It hid alerts that waited for you',
  );
  expect(within(page()).getByRole('link', { name: /Shorten the titles in the menu/ })).toHaveTextContent('No reason given');
});

it('shows counts without a share when a period has too few changes', () => {
  render(<PrototypeApp />);
  fireEvent.click(within(page()).getByRole('button', { name: 'Day' }));
  expect(within(page()).getByText('too few changes for a share')).toBeVisible();
  fireEvent.click(within(page()).getByRole('button', { name: 'Month' }));
  expect(within(page()).getAllByText('nothing to compare with')).toHaveLength(3);
});

it('changes with a rollback that is pressed, and opens a rollback in History', async () => {
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('tab', { name: 'History' }));
  fireEvent.click(screen.getByRole('button', { name: 'Rollback Show the queue on the page of a run' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rollback' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Rollbacks' }));
  expect(window.location.hash).toBe('#/history/rollbacks');
  expect(bar(/^Double review:/)).toHaveAccessibleName('Double review: 6 stay, 1 rolled back');

  fireEvent.click(within(page()).getByRole('link', { name: /Sort sessions by last activity/ }));
  const row = await screen.findByRole('listitem', { current: true });
  expect(row).toHaveTextContent('Rollback of “Sort sessions by last activity”');
  expect(row).toHaveFocus();
});

it('has no numbers for a project without rollbacks', () => {
  render(<PrototypeApp />);
  fireEvent.click(within(screen.getByRole('group', { name: 'Project filter' })).getByRole('button', { name: 'OrbitAudio' }));
  expect(within(page()).getByText('Only Nightdokk has rollbacks, so only it has numbers here.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Latest rollbacks' })).not.toBeInTheDocument();
});
