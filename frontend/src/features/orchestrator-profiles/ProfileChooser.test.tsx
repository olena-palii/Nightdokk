import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useProfilesStore } from '@/store/profiles';
import { chooseValue, openList } from '@/test/select';
import { ProfileChooser } from './ProfileChooser';

const STORAGE_KEY = 'nightdokk.prototype.orchestrator-profiles';

function Edit() {
  const { current, update } = useProfilesStore();
  const [stage] = current.stages;
  if (!stage) throw new Error('Missing stage');
  return <button onClick={() => update({ ...stage, enabled: !stage.enabled })}>Toggle the first stage</button>;
}

function show() {
  render(
    <PrototypeStoreProvider>
      <ProfileChooser />
      <Edit />
    </PrototypeStoreProvider>,
  );
}

const list = () => screen.getByRole('combobox', { name: 'Run profile' });
const choose = (name: string) => chooseValue(list(), name);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });

function options() {
  const found = openList(list())
    .getAllByRole('option')
    .map((option) => option.textContent);
  fireEvent.click(list());
  return found;
}

beforeEach(() => window.localStorage.clear());

it('lists every profile that the seed runs were launched with and opens the default one', () => {
  show();
  expect(list()).toHaveTextContent('StandardGeneral default');
  expect(options()).toEqual(['StandardGeneral default', 'Low cost', 'Double review']);
});

it('keeps your own profiles, adds the seed ones and makes the profile that was active the default', () => {
  const saved = ['Default', 'Mine'].map((name) => ({ name, stages: INITIAL_STAGE_DEFINITIONS }));
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ saved, active: 'Mine', draft: null }));
  show();
  expect(options()).toEqual(['MineGeneral default', 'Standard', 'Low cost', 'Double review']);
});

const chip = (row: string, name: string) => within(screen.getByRole('group', { name: row })).getByRole('button', { name });
const pressChip = (row: string, name: string) => fireEvent.click(chip(row, name));

it('moves the general default to the profile you choose, and only then lets you deprecate the old one', () => {
  show();
  expect(button('Deprecate')).not.toBeInTheDocument();
  choose('Low cost');
  pressChip('Default for', 'General default');
  expect(list()).toHaveTextContent('Low costGeneral default');
  expect(button('Deprecate')).not.toBeInTheDocument();
  choose('Standard');
  press('Deprecate');
  expect(options()).toEqual(['Low costGeneral default', 'Double review', 'StandardDeprecated']);
});

it('keeps a profile to the chosen projects, and names the projects that start with it', () => {
  show();
  choose('Low cost');
  expect(chip('Projects that can use it', 'All projects')).toHaveAttribute('aria-pressed', 'true');
  pressChip('Projects that can use it', 'Nightdokk');
  pressChip('Projects that can use it', 'GrandCapital');
  pressChip('Default for', 'Nightdokk');
  expect(chip('Default for', 'Nightdokk')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('GrandCapital starts with Standard, the general default.')).toBeVisible();
  expect(button('General default')).not.toBeInTheDocument();
  expect(list()).toHaveTextContent('Low costDefault for 1 project');
  expect(button('Deprecate')).not.toBeInTheDocument();
  expect(screen.getByText('Low cost is the default for Nightdokk. To deprecate it, first choose another default there.')).toBeVisible();
  pressChip('Default for', 'Nightdokk');
  expect(button('Deprecate')).toBeEnabled();
});

it('says for which projects a profile stops being the default when a press limits it', () => {
  show();
  choose('Low cost');
  pressChip('Default for', 'Nightdokk');
  pressChip('Default for', 'GrandCapital');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  pressChip('Projects that can use it', 'Nightdokk');
  expect(screen.getByRole('status')).toHaveTextContent('GrandCapital no longer starts with Low cost by default.');
  pressChip('Projects that can use it', 'GrandCapital');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('offers only to restore a deprecated profile', () => {
  show();
  choose('Low cost');
  press('Deprecate');
  expect(list()).toHaveTextContent('Low costDeprecated');
  expect(screen.queryByRole('group', { name: 'Default for' })).not.toBeInTheDocument();
  press('Restore');
  expect(button('Deprecate')).toBeEnabled();
  expect(options()).toEqual(['StandardGeneral default', 'Low cost', 'Double review']);
});

it('keeps the marks after a reload', () => {
  show();
  choose('Low cost');
  pressChip('Projects that can use it', 'Nightdokk');
  pressChip('Default for', 'Nightdokk');
  expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '')).toMatchObject({
    default: 'Standard',
    projects: { 'Low cost': ['nightdokk'] },
    projectDefaults: { nightdokk: 'Low cost' },
    deprecated: [],
  });
});

it('lists an unsaved edit against the profile it started from, and drops it when the edit is undone', () => {
  show();
  choose('Low cost');
  expect(screen.queryByRole('region', { name: 'Unsaved edits' })).not.toBeInTheDocument();
  press('Toggle the first stage');
  const edits = within(screen.getByRole('region', { name: 'Unsaved edits' }));
  expect(edits.getByRole('heading', { name: 'Unsaved edits to Low cost' })).toBeVisible();
  expect(within(edits.getByRole('list', { name: 'Changes' })).getAllByRole('listitem')).toHaveLength(1);
  expect(list()).toHaveTextContent('Low costUnsaved edits');
  expect(button('Deprecate')).not.toBeInTheDocument();
  press('Toggle the first stage');
  expect(screen.queryByRole('region', { name: 'Unsaved edits' })).not.toBeInTheDocument();
  expect(list()).toHaveTextContent(/^Low cost$/);
});

it('drops saved edits that no longer differ from their profile', () => {
  const saved = [{ name: 'Mine', stages: INITIAL_STAGE_DEFINITIONS }];
  const draft = { base: 'Mine', stages: INITIAL_STAGE_DEFINITIONS };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ saved, default: 'Mine', deprecated: [], draft }));
  show();
  expect(options()).toEqual(['MineGeneral default', 'Standard', 'Low cost', 'Double review']);
});

it('warns on another profile that a change there replaces the unsaved edits', () => {
  show();
  press('Toggle the first stage');
  choose('Low cost');
  expect(screen.getByText('A change to Low cost replaces your unsaved edits to Standard.')).toBeVisible();
});

it('saves the unsaved edits as a new profile, opens it and clears them', () => {
  show();
  press('Toggle the first stage');
  fireEvent.change(screen.getByLabelText('Profile name'), { target: { value: 'Mine' } });
  press('Save as profile');
  expect(list()).toHaveTextContent(/^Mine$/);
  expect(options()).toEqual(['StandardGeneral default', 'Low cost', 'Double review', 'Mine']);
  expect(screen.queryByRole('region', { name: 'Unsaved edits' })).not.toBeInTheDocument();
});
