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
const details = () => screen.getByRole('tabpanel', { name: /^(overview|plan|log|proof)$/ });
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

  it('marks a part of the goal as done after its proof is accepted', () => {
    open('#/managers/statement-import/proof');
    press('Accept proof-5');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByText(/A row with two currencies/).closest('li')).toHaveTextContent(/^Done:/);
    expect(screen.getByText(/Totals match the bank/).closest('li')).toHaveTextContent(/^Not done:/);
  });

  it('merges the run behind a proof when you accept it', () => {
    open('#/managers/statement-import/proof');
    expect(screen.getByRole('button', { name: 'Accept proof-5' })).toHaveTextContent('Accept and merge');
    expect(screen.getByText('run-115 has a conflict')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Accept proof-1' })).toBeNull();
    press('Accept proof-5');
    fireEvent.click(screen.getByRole('tab', { name: 'Plan' }));
    const status = (ticket: string) =>
      within(within(details()).getByRole('row', { name: (name) => name.includes(ticket) })).queryByRole('img', { name: 'Done' });
    expect(status('GC-5')).toBeVisible();
    expect(status('GC-8')).toBeNull();
  });

  it('shows only proofs of the chosen state', () => {
    open('#/managers/statement-import/proof');
    press('No proof yet');
    expect(screen.getByRole('region', { name: 'Totals match the bank' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Large statement' })).toBeNull();
  });

  it('shows every proof when a link opens one of them, and then filters from there', () => {
    open('#/managers/statement-import/proof');
    press('Ready for your review');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(within(details()).getByRole('link', { name: 'proof-3' }));
    expect(details().querySelector('#proof-3')).toBeInTheDocument();
    press('Ready for your review');
    expect(details().querySelector('#proof-3')).toBeNull();
    press('Accept proof-5');
    expect(details().querySelector('#proof-3')).toBeNull();
  });

  it('keeps the open tab when you choose another manager, and shows the regular work of a permanent one', () => {
    open('#/managers/statement-import/plan');
    press('Documentation');
    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
    expect(details()).toHaveTextContent('Every Friday');
  });

  it('opens the proof behind a part of the goal', () => {
    open('#/managers/statement-import');
    expect(within(details()).getByRole('link', { name: 'proof-3' })).toHaveAttribute('href', '#/managers/statement-import/proof/proof-3');
  });

  it('puts the emoji of the manager before the name of its board, and nothing before a board without one', () => {
    open('#/boards/brd-2');
    const emojiOf = (name: string) => screen.getByRole('tab', { name }).querySelector('[data-emoji]')?.getAttribute('data-emoji');
    expect(emojiOf('Statement Importer')).toBe('🏦');
    expect(emojiOf('Release v0.2')).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'Statement Importer' }).parentElement).toHaveTextContent('🏦');
  });

  it('shows only the chosen kind in the log', () => {
    open('#/managers/statement-import/log');
    expect(details()).toHaveTextContent('Started wave 3.');
    press('Your decision');
    expect(details()).toHaveTextContent('PDF statements stay out of scope.');
    expect(details()).not.toHaveTextContent('Started wave 3.');
  });

  it('keeps the log filter while you look at another tab', () => {
    open('#/managers/statement-import/log');
    press('Blocker');
    fireEvent.click(screen.getByRole('tab', { name: 'Plan' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(screen.getByRole('button', { name: 'Blocker' })).toHaveAttribute('aria-pressed', 'true');
    expect(details()).not.toHaveTextContent('Started wave 3.');
  });

  it('writes an accepted proof to the log', () => {
    open('#/managers/statement-import/proof');
    press('Accept proof-5');
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(details()).toHaveTextContent('Accepted proof-5.');
  });

  it('lists the designs of a manager with their status, and each design leads back to its manager', () => {
    open('#/managers/statement-import');
    const designs = within(within(details()).getByRole('region', { name: 'Designs' }));
    expect(designs.getAllByRole('img').map((icon) => icon.getAttribute('aria-label'))).toEqual(['Implemented', 'In progress', 'Cancelled']);
    fireEvent.click(designs.getByRole('link', { name: 'Import statements in several currencies' }));
    fireEvent.click(screen.getByRole('link', { name: 'Statement import' }));
    expect(window.location.hash).toBe('#/managers/statement-import/overview');
  });
});
