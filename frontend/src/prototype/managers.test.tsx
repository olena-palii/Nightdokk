import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { pressBack } from '@/test/pressBack';
import { PrototypeApp } from './PrototypeShell';
import { chooseValue } from '@/test/select';

const emojisOf = (element: HTMLElement | null) =>
  [...(element?.querySelectorAll('[data-emoji]') ?? [])].map((face) => face.getAttribute('data-emoji'));

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp />);
}

const STATES: readonly (string | null)[] = ['Needs you', 'Blocked', 'Working', 'Sleeping'];
const pick = (label: string, option: string | RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const list = () => within(screen.getByRole('tabpanel', { name: 'List of managers' }));
const pages = () => within(screen.getByRole('navigation', { name: 'Pages' }));
const details = () => screen.getByRole('tabpanel', { name: /^(overview|plan|log|proof|questions|settings)$/ });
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
    const [inHead, ...inList] = screen.getAllByRole('link', { name: /^Board .* Statement Importer$/ });
    expect(inList).toHaveLength(1);
    expect(inHead).toHaveAttribute('href', '#/boards/brd-2');
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Wakes up for' })).getByRole('link', { name: /^Board .* Statement Importer$/ }),
    );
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
    expect(emojisOf(screen.getByRole('heading', { name: 'Statement Importer' }).parentElement)).toEqual(['🏦']);
  });

  it('shows only the chosen kind in the log', () => {
    open('#/managers/statement-import/log');
    expect(details()).toHaveTextContent('Started GC-5, GC-7 and GC-8.');
    press('Your decision');
    expect(details()).toHaveTextContent('PDF statements stay out of scope.');
    expect(details()).not.toHaveTextContent('Started GC-5, GC-7 and GC-8.');
  });

  it('keeps the log filter while you look at another tab', () => {
    open('#/managers/statement-import/log');
    press('Blocker');
    fireEvent.click(screen.getByRole('tab', { name: 'Plan' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(screen.getByRole('button', { name: 'Blocker' })).toHaveAttribute('aria-pressed', 'true');
    expect(details()).not.toHaveTextContent('Started GC-5, GC-7 and GC-8.');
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
    expect(designs.getAllByRole('img').map((icon) => icon.getAttribute('aria-label'))).toEqual(['In progress']);
    fireEvent.click(designs.getByRole('link', { name: 'Import statements in several currencies' }));
    fireEvent.click(screen.getByRole('link', { name: 'Statement import' }));
    expect(window.location.hash).toBe('#/managers/statement-import/overview');
  });

  it('lists archived managers by day on their own tab', () => {
    open('#/managers');
    fireEvent.click(screen.getByRole('tab', { name: /^Archived/ }));
    expect(screen.queryByRole('button', { name: 'Statement import' })).toBeNull();
    const text = screen.getByRole('tabpanel', { name: 'List of managers' }).textContent;
    const found = ['9 Dec', 'Prototype refactor', '4 Dec', 'CSV parser', '25 Nov', 'Backup'].map((part) => text.indexOf(part));
    expect(found).not.toContain(-1);
    expect(found).toEqual([...found].sort((a, b) => a - b));
    press('CSV parser');
    expect(screen.getByRole('region', { name: 'CSV parser' })).toHaveTextContent('A CSV file of any bank opens as a table.');
    press('Close manager details');
    expect(screen.getByRole('tab', { name: /^Archived/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('creates a manager with a goal and opens it', () => {
    open('#/managers');
    press('Create new');
    const create = screen.getByRole('button', { name: 'Create manager' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Phone layout' } });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Goal' }), { target: { value: 'Every page fits a phone.' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'csv parser' } });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Phone layout' } });
    pick('Project', 'OrbitAudio');
    fireEvent.click(create);
    expect(emojisOf(screen.getByRole('button', { name: 'Change the emoji of Phone layout' }))).toEqual(['📱']);
    expect(screen.getByRole('region', { name: 'Phone layout' })).toHaveTextContent('Every page fits a phone.');
    expect(screen.getByRole('region', { name: 'Phone layout' })).toHaveTextContent('OrbitAudio');
    fireEvent.click(within(screen.getByRole('region', { name: 'Wakes up for' })).getByRole('link', { name: /^Board .* Phone layout$/ }));
    expect(screen.getByRole('tab', { name: 'Phone layout' })).toHaveAttribute('aria-selected', 'true');
  });

  it('lets one manager differ from its profile, and keeps the others as they were', () => {
    open('#/managers/run-reliability/settings');
    const list = (name: string) => screen.getByRole('combobox', { name });
    expect(list('Model')).toHaveTextContent(/Opus.*5\.6/);
    chooseValue(list('Model'), 'claude-sonnet');
    chooseValue(list('When a run asks'), 'leave');
    const mostRuns = () => screen.getByRole('spinbutton', { name: 'Most runs at once' });
    fireEvent.change(mostRuns(), { target: { value: '2' } });
    fireEvent.blur(mostRuns());
    press('Notification chimes');
    expect(mostRuns()).toHaveValue('5');
    expect(list('Model')).toHaveAttribute('data-value', 'claude-opus');
    expect(list('When a run asks')).toHaveAttribute('data-value', 'answer');
    press('Run reliability');
    expect(list('Model')).toHaveAttribute('data-value', 'claude-sonnet');
    expect(list('When a run asks')).toHaveAttribute('data-value', 'leave');
    expect(mostRuns()).toHaveValue('2');
  });

  it('gives the model of a profile only to new managers, and its other settings to every manager', () => {
    open('#/managers');
    press('Setup');
    chooseValue(screen.getByRole('combobox', { name: 'Manager model' }), 'claude-sonnet');
    chooseValue(screen.getByRole('combobox', { name: 'When a run asks' }), 'leave');
    fireEvent.click(pages().getByRole('button', { name: /^Managers/ }));
    press('Run reliability');
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveAttribute('data-value', 'claude-opus');
    expect(screen.getByRole('combobox', { name: 'When a run asks' })).toHaveAttribute('data-value', 'leave');
    press('Create new');
    const dialog = within(screen.getByRole('dialog', { name: 'New manager' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Phone layout' } });
    fireEvent.change(dialog.getByRole('textbox', { name: 'Goal' }), { target: { value: 'Every page fits a phone.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create manager' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('region', { name: 'Phone layout' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveAttribute('data-value', 'claude-sonnet');
    expect(screen.getByRole('combobox', { name: 'When a run asks' })).toHaveAttribute('data-value', 'leave');
    fireEvent.click(screen.getByRole('link', { name: 'Feature lead' }));
    chooseValue(screen.getByRole('combobox', { name: 'Manager model' }), 'claude-opus');
    fireEvent.click(pages().getByRole('button', { name: /^Managers/ }));
    press('Phone layout');
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveAttribute('data-value', 'claude-sonnet');
  });

  it('opens the default profile of orchestrators, whichever one was open there, and leads back', async () => {
    open('#/stages');
    const shown = () => screen.getByRole('combobox', { name: 'Run profile' });
    chooseValue(shown(), 'Low cost');
    fireEvent.click(screen.getByRole('tab', { name: 'Managers' }));
    fireEvent.click(screen.getByRole('link', { name: 'Standard' }));
    expect(shown()).toHaveAttribute('data-value', 'Standard');
    await pressBack('← Back to Manager setup');
    expect(screen.getByRole('heading', { name: 'Manager setup', level: 1 })).toBeInTheDocument();
  });

  it('says when there is no such profile of managers', () => {
    open('#/manager-setup/unknown');
    expect(screen.getByText('There is no such manager profile.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Manager profile' })).toBeNull();
  });

  it('shows the setup of managers beside that of orchestrators', () => {
    open('#/stages');
    fireEvent.click(screen.getByRole('tab', { name: 'Managers' }));
    expect(screen.getByRole('heading', { name: 'Manager setup', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Manager profile' })).toHaveTextContent('Feature lead');
    chooseValue(screen.getByRole('combobox', { name: 'Manager profile' }), 'Prevention');
    expect(screen.getByRole('combobox', { name: 'Start an experiment' })).toHaveTextContent('Asks you first');
    chooseValue(screen.getByRole('combobox', { name: 'Skill with the rules' }), '');
    expect(screen.getByText('Every task gets')).toBeInTheDocument();
  });

  it('adds a skill on some pages, and leads to what the skill says', () => {
    open('#/manager-setup');
    const row = () => within(screen.getByRole('region', { name: 'Skills by page' })).getByRole('row', { name: /^Boards/ });
    fireEvent.click(within(row()).getByRole('combobox', { name: 'Skill for Boards' }));
    fireEvent.click(screen.getByRole('option', { name: 'repo-search' }));
    expect(within(row()).getByRole('link', { name: 'View skill: repo-search' })).toBeInTheDocument();
    pick('Manager profile', 'Prevention');
    expect(screen.queryByRole('row', { name: /^Boards/ })).toBeNull();
    expect(screen.getByRole('region', { name: 'What it may do' })).toHaveTextContent('Chat opens with it onPrevention, Experiments');
    fireEvent.click(screen.getByRole('link', { name: 'View skill: issue-patterns' }));
    expect(screen.getByText('Find issues that share a cause.')).toBeInTheDocument();
  });

  it('archives the board together with its manager', () => {
    open('#/managers/statement-import/settings');
    press('Archive the manager');
    fireEvent.click(pages().getByRole('button', { name: 'Boards' }));
    expect(screen.getByRole('tab', { name: 'Release v0.2' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Statement Importer' })).toBeNull();
  });

  it('accepts no proofs of an archived manager', () => {
    open('#/managers/statement-import/proof');
    expect(screen.getByRole('button', { name: 'Accept proof-5' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    press('Archive the manager');
    fireEvent.click(screen.getByRole('tab', { name: 'Proof of work' }));
    expect(details()).toHaveTextContent('proof-5');
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
  });

  it('restores an archived manager with its board', () => {
    open('#/managers/statement-import/settings');
    press('Archive the manager');
    fireEvent.click(screen.getByRole('tab', { name: /^Active/ }));
    expect(screen.queryByRole('button', { name: 'Statement import' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Archived/ }));
    press('Statement import');
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    press('Restore the manager');
    expect(screen.getByRole('tab', { name: /^Active/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('link', { name: /^Board GC-3/ }));
    expect(screen.getByRole('tab', { name: 'Statement Importer' })).toHaveAttribute('aria-selected', 'true');
  });

  it('renames a manager together with its designs, but never to the name of another manager', () => {
    open('#/managers/statement-import/settings');
    const rename = (value: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value } });
    rename('Run reliability');
    expect(screen.getByText('Another manager has this name.')).toBeInTheDocument();
    rename('');
    expect(screen.getByRole('region', { name: 'Statement import' })).toBeInTheDocument();
    rename('Bank import');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(within(screen.getByRole('region', { name: 'Bank import' })).getByRole('region', { name: 'Designs' })).toBeInTheDocument();
  });

  it('offers only the projects you look at for a new manager', () => {
    open('#/managers');
    fireEvent.click(screen.getByRole('button', { name: 'GrandCapital' }));
    press('Create new');
    fireEvent.click(screen.getByRole('combobox', { name: 'Project' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['GrandCapital']);
  });

  it('sends all answers together, and keeps the questions that have none', () => {
    open('#/managers/statement-import/questions');
    const send = () => within(details()).getByRole('button', { name: /^Send/ });
    expect(send()).toBeDisabled();
    expect(within(details()).getAllByText('Recommended')).toHaveLength(3);
    fireEvent.click(within(details()).getByRole('button', { name: /New ones, and the last three months/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Answer to: What do we show/ }), { target: { value: 'Show the bank' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('tab', { name: /^Questions/ }));
    expect(send()).toHaveTextContent('Send 2 answers');
    fireEvent.click(send());
    expect(within(details()).getAllByRole('heading')).toHaveLength(1);
    expect(details()).toHaveTextContent('How should the export round converted amounts?');
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(details()).toHaveTextContent('B) New ones, and the last three months');
    expect(details()).toHaveTextContent('Show the bank');
  });

  it('counts the managers that need you in the menu, without archived ones', () => {
    open('#/managers/statement-import/settings');
    const inMenu = () => pages().getByRole('button', { name: /^Managers/ });
    expect(inMenu()).toHaveTextContent('3');
    press('Archive the manager');
    expect(inMenu()).toHaveTextContent('2');
  });

  it('asks nothing for an archived manager', () => {
    open('#/managers/statement-import/settings');
    press('Archive the manager');
    fireEvent.click(screen.getByRole('tab', { name: 'Questions' }));
    expect(details()).toHaveTextContent('An archived manager waits for no answers.');
  });

  it('opens a manager in full view, keeps its links there, and goes back to the list', async () => {
    open('#/managers/statement-import/overview');
    press('Full view');
    expect(screen.queryByRole('tabpanel', { name: 'List of managers' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Statement import', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'proof-3' })).toHaveAttribute('href', '#/manager/statement-import/proof/proof-3');
    fireEvent.click(screen.getByRole('tab', { name: 'Plan' }));
    await pressBack('← Back to Managers');
    expect(list().getByRole('button', { name: 'Statement import' })).toBeInTheDocument();
  });

  it('keeps the linked proof in full view, also when a filter would hide it', () => {
    open('#/managers/statement-import/proof');
    press('Ready for your review');
    expect(details().querySelector('#proof-3')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('link', { name: 'proof-3' }));
    press('Full view');
    expect(window.location.hash).toBe('#/manager/statement-import/proof/proof-3');
    expect(details().querySelector('#proof-3')).toBeInTheDocument();
  });

  it('says that there is no such manager, and leads back to the list', () => {
    open('#/manager/unknown/overview');
    expect(screen.getByText('There is no such manager.')).toBeInTheDocument();
    press('← Back to Managers');
    expect(list().getByRole('button', { name: 'Statement import' })).toBeInTheDocument();
  });

  it('changes the emoji to a found one, or to any emoji you type', () => {
    open('#/managers/run-reliability/overview');
    const choose = (query: string, name: string) => {
      press('Change the emoji of Run reliability');
      fireEvent.change(screen.getByRole('searchbox', { name: 'Search emojis' }), { target: { value: query } });
      press(name);
    };
    const shown = () => screen.getByRole('button', { name: 'Change the emoji of Run reliability' });
    choose('rocket', 'rocket launch start');
    expect(emojisOf(shown())).toEqual(['🚀']);
    expect(emojisOf(screen.getByRole('tabpanel', { name: 'List of managers' }))).toContain('🚀');
    choose('🇺🇦', 'Use 🇺🇦');
    expect(emojisOf(shown())).toEqual(['🇺🇦']);
  });
});

it('gives a manager to a board without one, and then offers no other', async () => {
  window.history.replaceState(null, '', '#/boards/brd-3');
  render(<PrototypeApp />);
  const menu = () => fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));
  menu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add a manager' }));
  const dialog = within(screen.getByRole('dialog', { name: 'New manager for Release v0.2' }));
  expect(dialog.queryByRole('combobox', { name: 'Project' })).toBeNull();
  fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Release lead' } });
  fireEvent.change(dialog.getByRole('textbox', { name: 'Goal' }), { target: { value: 'The release is out.' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Create manager' }));
  menu();
  expect(screen.getByRole('menuitem', { name: 'Archive board' })).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: 'Add a manager' })).toBeNull();
  menu();
  fireEvent.click(screen.getByRole('button', { name: 'Update the screenshots in the README' }));
  fireEvent.click(screen.getByRole('button', { name: 'Full view' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Release lead' }));
  expect(screen.getAllByRole('link', { name: 'Board ND-29 Release v0.2' })).toHaveLength(2);
});

it('closes the dialog of a board when you go to another board', () => {
  open('#/boards/brd-3');
  press('Board actions');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add a manager' }));
  expect(screen.getByRole('dialog', { name: /^New manager for/ })).toBeVisible();
  act(() => {
    window.history.replaceState(null, '', '#/boards/brd-1');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(screen.queryByRole('dialog', { name: /^New manager for/ })).toBeNull();
});

it('plans the tickets of the board, and says why one cannot start yet', () => {
  window.history.replaceState(null, '', '#/managers/run-reliability/plan');
  render(<PrototypeApp />);
  const part = (name: string) => within(details()).getByRole('region', { name });
  expect(part('Can start')).toHaveTextContent('ND-11');
  expect(part('Can start')).toHaveTextContent('up to 5 runs at once');
  expect(part('Next, step 1')).toHaveTextContent(/ND-8.*Waits for ND-7/);
  expect(details()).not.toHaveTextContent('ND-72');
});

it('says how many tickets are open before a board goes to the archive, and restores it with its manager', () => {
  window.history.replaceState(null, '', '#/boards/brd-2');
  render(<PrototypeApp />);
  const action = (name: string | RegExp) => {
    fireEvent.click(screen.getByRole('button', { name: 'Board actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name }));
  };
  action('Archive board');
  const dialog = within(screen.getByRole('dialog', { name: 'Archive board: Statement Importer' }));
  expect(dialog.getByText(/^\d+ tickets are still open\.$/)).toBeVisible();
  expect(dialog.getByText(/Its manager Statement import stops working/)).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Archive' }));
  expect(screen.queryByRole('tab', { name: 'Statement Importer' })).toBeNull();
  fireEvent.click(pages().getByRole('button', { name: /^Managers/ }));
  expect(list().queryByRole('button', { name: 'Statement import' })).toBeNull();
  fireEvent.click(pages().getByRole('button', { name: 'Boards' }));
  action(/^Archived boards/);
  fireEvent.change(screen.getByLabelText('Filter archived boards'), { target: { value: 'Statement' } });
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  fireEvent.click(pages().getByRole('button', { name: /^Managers/ }));
  expect(list().getByRole('button', { name: 'Statement import' })).toBeVisible();
});

it('marks a ticket whose run you cancelled, and puts each waiting ticket after the one it waits for', () => {
  window.history.replaceState(null, '', '#/managers/statement-import/plan');
  render(<PrototypeApp />);
  const part = (name: string) => within(details()).getByRole('region', { name });
  expect(part('Can start')).toHaveTextContent(/GC-16.*Cancelled by you/);
  expect(part('Next, step 1')).toHaveTextContent('GC-6');
  expect(part('Next, step 2')).toHaveTextContent('GC-15');
});
