import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useProfilesStore } from '@/store/profiles';
import { ProfilePanel } from './ProfilePanel';

const STORAGE_KEY = 'nightdokk.prototype.orchestrator-profiles';

function Edit() {
  const { current, update } = useProfilesStore();
  const [stage, second] = current.stages;
  if (!stage || !second) throw new Error('Missing stage');
  return (
    <>
      <button onClick={() => update({ ...stage, enabled: !stage.enabled })}>Toggle the first stage</button>
      <button onClick={() => update({ ...second, enabled: !second.enabled })}>Toggle the second stage</button>
    </>
  );
}

function show() {
  render(
    <PrototypeStoreProvider>
      <ProfilePanel />
      <Edit />
    </PrototypeStoreProvider>,
  );
}

const cards = () => within(screen.getByRole('list', { name: 'Profiles' }));
const card = (name: string) => within(cards().getByRole('listitem', { name }));
const names = () =>
  cards()
    .getAllByRole('listitem')
    .map((item) => item.getAttribute('aria-label'));

beforeEach(() => window.localStorage.clear());

it('lists every profile that the seed runs were launched with', () => {
  show();
  expect(names()).toEqual(['default', 'low-cost', 'double-review']);
});

it('keeps your own profiles, adds the seed ones and prefers the profile that was active before marks existed', () => {
  const saved = ['Default', 'Mine'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ saved, active: 'Mine', draft: null }));
  show();
  expect(names()).toEqual(['default', 'Mine', 'low-cost', 'double-review']);
  expect(card('Mine').getByText('Preferred')).toBeVisible();
});

it('works with profiles of any name and no preferred one', () => {
  const saved = [{ name: 'steady', stages: INITIAL_STAGE_DEFINITIONS }];
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ saved, preferred: null, deprecated: [], draft: null }));
  show();
  expect(screen.queryByText('Preferred')).not.toBeInTheDocument();
  expect(card('steady').getByText('Shown below')).toBeVisible();
});

it('moves the preferred mark to the profile you prefer', () => {
  show();
  expect(card('default').getByText('Preferred')).toBeVisible();
  fireEvent.click(card('low-cost').getByRole('button', { name: 'Prefer' }));
  expect(card('low-cost').getByText('Preferred')).toBeVisible();
  expect(card('default').queryByText('Preferred')).not.toBeInTheDocument();
  fireEvent.click(card('low-cost').getByRole('button', { name: 'Stop preferring' }));
  expect(screen.queryByText('Preferred')).not.toBeInTheDocument();
});

it('takes the preferred mark off a deprecated profile and offers only to restore it', () => {
  show();
  fireEvent.click(card('default').getByRole('button', { name: 'Deprecate' }));
  expect(card('default').getByText('Deprecated')).toBeVisible();
  expect(card('default').queryByText('Preferred')).not.toBeInTheDocument();
  expect(card('default').queryByRole('button', { name: 'Prefer' })).not.toBeInTheDocument();
  fireEvent.click(card('default').getByRole('button', { name: 'Restore' }));
  expect(card('default').getByRole('button', { name: 'Prefer' })).toBeEnabled();
});

it('does not let you deprecate the last profile that is still offered', () => {
  show();
  fireEvent.click(card('default').getByRole('button', { name: 'Deprecate' }));
  fireEvent.click(card('low-cost').getByRole('button', { name: 'Deprecate' }));
  expect(card('double-review').getByRole('button', { name: 'Deprecate' })).toBeDisabled();
});

it('keeps the marks after a reload', () => {
  show();
  fireEvent.click(card('low-cost').getByRole('button', { name: 'Deprecate' }));
  expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '')).toMatchObject({ preferred: 'default', deprecated: ['low-cost'] });
});

it('lists an unsaved edit against the profile it started from, and drops it when the edit is undone', () => {
  show();
  fireEvent.click(card('low-cost').getByRole('button', { name: 'Show below' }));
  expect(screen.queryByRole('region', { name: 'Unsaved edits' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Toggle the first stage' }));
  const edits = within(screen.getByRole('region', { name: 'Unsaved edits' }));
  expect(edits.getByRole('heading', { name: 'Unsaved edits to low-cost' })).toBeVisible();
  expect(within(edits.getByRole('list', { name: 'Changes' })).getAllByRole('listitem')).toHaveLength(1);
  expect(edits.getByText('Shown below')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Toggle the first stage' }));
  expect(screen.queryByRole('region', { name: 'Unsaved edits' })).not.toBeInTheDocument();
  expect(card('low-cost').getByText('Shown below')).toBeVisible();
});

it('saves the unsaved edits as a new profile and clears them', () => {
  show();
  expect(card('default').getByText('9 of 10 steps on')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Toggle the second stage' }));
  fireEvent.change(screen.getByLabelText('Profile name'), { target: { value: 'No manager' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save as profile' }));
  expect(names()).toEqual(['default', 'low-cost', 'double-review', 'No manager']);
  expect(card('No manager').getByText('7 of 10 steps on')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Unsaved edits' })).not.toBeInTheDocument();
  expect(card('default').getByText('Preferred')).toBeVisible();
});
