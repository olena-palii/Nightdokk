import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';
import { dragWithMouse } from '@/test/drag';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function open(address: string) {
  window.history.replaceState(null, '', address);
  render(<PrototypeApp />);
}

function goTo(hash: string) {
  window.history.replaceState(null, '', hash);
  fireEvent(window, new PopStateEvent('popstate'));
}

const card = (name: string) => within(screen.getByRole('region', { name }));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const modelsOf = (name: string) =>
  within(screen.getByRole('list', { name: `Models of ${name}` }))
    .queryAllByRole('listitem')
    .map((item) => item.textContent);

it('starts with the design: a model for each block, a project of its own and three rows', () => {
  open('/#/settings/models');
  expect(modelsOf('Runs, all projects')).toEqual(['Opus', 'GPT Astra']);
  expect(modelsOf('Runs, OrbitAudio')).toEqual(['Sonnet', 'GPT Sol']);
  expect(modelsOf('Managers, all projects')).toEqual(['Opus']);
  expect(modelsOf('Lead, all projects')).toEqual(['Opus']);
  expect(modelsOf('row 3')).toEqual(['Haiku', 'GPT Luna', 'Gemini Hydrogen']);
});

it('adds a model after the others, and keeps the last model of a block', () => {
  open('/#/settings/models');
  expect(screen.queryByRole('button', { name: 'Remove Opus from Managers, all projects' })).not.toBeInTheDocument();
  press('Add a model to Managers, all projects');
  press(/^GPT Sol/);
  expect(modelsOf('Managers, all projects')).toEqual(['Opus', 'GPT Sol']);
  press('Remove Opus from Managers, all projects');
  expect(modelsOf('Managers, all projects')).toEqual(['GPT Sol']);
});

it('gives a project its own models for one block, and takes them away again', () => {
  open('/#/settings/models');
  press('Add a project to Lead');
  fireEvent.click(within(screen.getByRole('group', { name: 'Add a project to Lead' })).getByRole('button', { name: 'Nightdokk' }));
  expect(modelsOf('Lead, Nightdokk')).toEqual(['Opus']);
  expect(screen.queryByRole('list', { name: 'Models of Managers, Nightdokk' })).not.toBeInTheDocument();
  press('Remove Nightdokk from Lead');
  expect(screen.queryByRole('list', { name: 'Models of Lead, Nightdokk' })).not.toBeInTheDocument();
});

it('moves rows and models in a row by dragging and with the arrow keys', () => {
  open('/#/settings/models');
  dragWithMouse(screen.getByRole('button', { name: 'Move row 1' }), screen.getByRole('button', { name: 'Move row 2' }));
  expect(modelsOf('row 1')).toEqual(['Sonnet', 'GPT Sol']);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Move Sonnet in row 1' }), { key: 'ArrowRight' });
  expect(modelsOf('row 1')).toEqual(['GPT Sol', 'Sonnet']);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Move row 1' }), { key: 'ArrowDown' });
  expect(modelsOf('row 2')).toEqual(['GPT Sol', 'Sonnet']);
});

it('adds an empty row and removes one', () => {
  open('/#/settings/models');
  press('Add row');
  expect(modelsOf('row 4')).toEqual([]);
  press('Remove row 4');
  expect(screen.queryByRole('list', { name: 'Models of row 4' })).not.toBeInTheDocument();
});

it('names the new default where an agent is on Default', () => {
  open('/#/settings/models');
  press('Remove Opus from Runs, all projects');
  goTo('#/stages/work');
  expect(screen.getByRole('combobox', { name: 'Run agent model' })).toHaveTextContent('Default (GPT Astra)');
});

it('says on Home that runs wait when a limit ends and nothing can take over, and offers a fallback', () => {
  open('/?claude=no-limit#/settings/models');
  press('Remove GPT Astra from Runs, all projects');
  press('Remove Sonnet from Runs, OrbitAudio');
  press('Remove row 1');
  press('Remove row 1');
  goTo('#/home');
  expect(screen.getByText(/^Claude has no limit left until 06:00\. \d+ runs? waits?$/)).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: 'Add a fallback' }));
  expect(card('Replacements').getByRole('button', { name: 'Add row' })).toBeVisible();
});

it('says nothing of waiting runs while another model can take over', () => {
  open('/?claude=no-limit#/home');
  expect(screen.queryByRole('link', { name: 'Add a fallback' })).not.toBeInTheDocument();
});

it('says in the settings of a manager who works instead, and that a new conversation starts', () => {
  open('/#/settings/models');
  press('Add a model to Managers, all projects');
  press(/^Gemini Neon/);
  goTo('#/settings/accounts');
  const antigravity = () => within(screen.getByRole('listitem', { name: 'Antigravity' }));
  fireEvent.click(antigravity().getByRole('button', { name: 'Sign in' }));
  fireEvent.change(antigravity().getByRole('textbox', { name: 'Code or address' }), { target: { value: 'abc' } });
  fireEvent.click(antigravity().getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Use Claude' }));
  goTo('#/managers/run-reliability/settings');
  expect(
    screen.getByText('Gemini Neon works instead of Opus, because Claude is off. A new conversation starts in this chat.'),
  ).toBeVisible();
});

it('keeps the effort shown as one that the new default has', () => {
  open('/#/stages/work');
  fireEvent.click(screen.getByRole('combobox', { name: 'Run agent effort' }));
  fireEvent.click(screen.getByRole('option', { name: 'Max' }));
  goTo('#/settings/models');
  press('Remove Opus from Runs, all projects');
  goTo('#/stages/work');
  expect(screen.getByRole('combobox', { name: 'Run agent effort' })).toHaveTextContent('Extra high');
});
