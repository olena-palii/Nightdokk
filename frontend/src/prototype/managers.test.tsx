import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrototypeApp } from './PrototypeShell';

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp />);
}

const STATES: readonly (string | null)[] = ['Needs you', 'Blocked', 'Working', 'Sleeping'];
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const list = () => within(screen.getByRole('tabpanel', { name: 'List of managers' }));
const names = () =>
  list()
    .getAllByRole('button')
    .map((button) => button.textContent);

describe('managers', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('puts the managers that need you first', () => {
    open('#/managers');
    const states = list()
      .getAllByRole('img')
      .map((icon) => icon.getAttribute('aria-label'))
      .filter((label) => STATES.includes(label));
    expect(states).toEqual([...states].sort((a, b) => STATES.indexOf(a) - STATES.indexOf(b)));
    expect(states[0]).toBe('Needs you');
  });

  it('opens a manager beside the list and closes it', () => {
    open('#/managers');
    press('Notification chimes');
    expect(screen.getByRole('region', { name: 'Notification chimes' })).toHaveTextContent('A burst of notifications plays one chime');
    press('Close manager details');
    expect(screen.queryByRole('region', { name: 'Notification chimes' })).toBeNull();
    expect(window.location.hash).toBe('#/managers');
  });

  it('shows which parts of the goal are done, and leads to the board', () => {
    open('#/managers/statement-import');
    const state = (text: RegExp) => screen.getByText(text).closest('li');
    expect(state(/A large statement imports/)).toHaveTextContent(/^Done:/);
    expect(state(/Totals match the bank/)).toHaveTextContent(/^Not done:/);
    fireEvent.click(screen.getByRole('link', { name: /^Board .* Statement Importer$/ }));
    expect(screen.getByRole('tab', { name: 'Statement Importer' })).toHaveAttribute('aria-selected', 'true');
  });

  it('finds a manager by its goal', () => {
    open('#/managers');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search managers' }), { target: { value: 'survives a crash' } });
    expect(names()).toEqual(['Run reliability']);
  });

  it('hides managers of all projects and of other projects when one project is chosen', () => {
    open('#/managers');
    expect(names()).toContain('Documentation');
    fireEvent.click(within(screen.getByRole('group', { name: 'Project filter' })).getByRole('button', { name: 'OrbitAudio' }));
    expect(names()).toEqual(['Notification chimes']);
  });

  it('puts the emoji of the manager before the name of its board, and nothing before a board without one', () => {
    open('#/boards/brd-2');
    const emojiOf = (name: string) => screen.getByRole('tab', { name }).querySelector('[data-emoji]')?.getAttribute('data-emoji');
    expect(emojiOf('Statement Importer')).toBe('🏦');
    expect(emojiOf('Release v0.2')).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'Statement Importer' }).parentElement).toHaveTextContent('🏦');
  });
});
