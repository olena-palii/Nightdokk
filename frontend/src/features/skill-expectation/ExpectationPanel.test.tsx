import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const panel = () => within(screen.getByRole('region', { name: 'Expected and actual use' }));
const popover = (label: string) => within(screen.getByRole('group', { name: label }));

function open(skill: string) {
  window.location.hash = `#/library/${skill}`;
  render(<PrototypeApp />);
}

it('leads from the skill in the list to the step that missed it', async () => {
  window.location.hash = '#/library';
  render(<PrototypeApp />);
  fireEvent.click(screen.getByRole('link', { name: '2 to check' }));
  await screen.findByRole('heading', { name: 'Skill · design-review', level: 1 });
  const missed = panel().getByText('Expected, not used').closest('li');
  if (!missed) throw new Error('Missing the missed step');
  fireEvent.click(within(missed).getByRole('button', { name: 'run-112' }));
  const step = (await screen.findByLabelText('Skills for Render acceptance criteria checklist, 2 to check')).closest('details');
  expect(step).toHaveTextContent(/design-review.*Expected, not used/);
  expect(step).toHaveTextContent(/code-review v2.*Used, not expected/);
});

it('marks use by an agent as wrong after a second click, also when use elsewhere is fine', () => {
  open('test-suite');
  expect(panel().queryByRole('list', { name: 'To check' })).toBeNull();
  fireEvent.click(panel().getByRole('button', { name: 'Change agents' }));
  fireEvent.change(popover('Agents').getByLabelText('Search agents'), { target: { value: 'cod' } });
  expect(popover('Agents').queryByRole('button', { name: /tester/ })).toBeNull();
  fireEvent.click(popover('Agents').getByRole('button', { name: /coder/ }));
  expect(popover('Agents').getByRole('button', { name: /coder/ })).toHaveTextContent('coderExpected');
  fireEvent.click(popover('Agents').getByRole('button', { name: /coder/ }));
  expect(panel().getByTitle('Not expected')).toHaveTextContent('coder');
  expect(
    panel()
      .getAllByTitle('Expected')
      .map((badge) => badge.textContent),
  ).toEqual(['Expected: tester', 'Expected: verifier']);
  const wrong = within(panel().getByRole('list', { name: 'To check' }));
  expect(wrong.getAllByText('Used, not expected')).toHaveLength(wrong.getAllByRole('listitem').length);
  expect(wrong.getByRole('button', { name: 'run-108' })).toBeVisible();
});

it('compares again when the areas or the switch change', () => {
  open('design-review');
  expect(panel().getByRole('list', { name: 'To check' })).toHaveTextContent(/run-112.*run-110|run-110.*run-112/);
  fireEvent.click(panel().getByRole('switch', { name: 'Use anywhere else is suspicious' }));
  expect(panel().getByRole('list', { name: 'To check' })).not.toHaveTextContent('run-110');
  fireEvent.click(panel().getByRole('button', { name: 'Change areas' }));
  fireEvent.click(popover('Areas').getByRole('button', { name: 'Clear' }));
  fireEvent.click(popover('Areas').getByRole('button', { name: /infra/ }));
  expect(panel().queryByRole('list', { name: 'To check' })).toBeNull();
});

it('starts an expectation with everything and can remove it', () => {
  open('repo-search');
  fireEvent.click(panel().getByRole('button', { name: 'Set expectation' }));
  for (const all of ['All agents', 'All tags', 'All areas']) expect(panel().getByText(all)).toBeVisible();
  fireEvent.click(panel().getByRole('button', { name: 'Remove expectation' }));
  expect(panel().getByRole('button', { name: 'Set expectation' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'Expected and actual use' })).toHaveFocus();
});

it('says that no step was expected while it lists suspicious ones', () => {
  open('design-review');
  fireEvent.click(panel().getByRole('button', { name: 'Change areas' }));
  fireEvent.click(popover('Areas').getByRole('button', { name: 'Clear' }));
  fireEvent.click(popover('Areas').getByRole('button', { name: /infra/ }));
  expect(panel().getByText('No finished step where it was expected yet.')).toBeVisible();
  expect(panel().getAllByText('Used, suspicious').length).toBeGreaterThan(0);
});

it('says that the expected steps cannot be compared when no agent could have used the skill', () => {
  open('test-suite');
  fireEvent.click(panel().getByRole('button', { name: 'Change agents' }));
  fireEvent.click(popover('Agents').getByRole('button', { name: 'Clear' }));
  fireEvent.click(popover('Agents').getByRole('button', { name: /reviewer/ }));
  expect(panel().getByText('Finished steps where it was expected: 29. None of them can be compared.')).toBeVisible();
});

it('names the projects with no areas only while the expectation uses areas', () => {
  open('design-review');
  expect(panel().getByText('No areas set, so only agents and tags count: OrbitAudio')).toBeVisible();
  fireEvent.click(panel().getByRole('button', { name: 'Change areas' }));
  fireEvent.click(popover('Areas').getByRole('button', { name: 'Clear' }));
  expect(panel().queryByText(/No areas set/)).toBeNull();
});
