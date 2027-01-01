import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askSuggested } from '@/test/askSuggested';
import { PrototypeApp } from './PrototypeShell';

const emojisOf = (element: HTMLElement | null) =>
  [...(element?.querySelectorAll('[data-emoji]') ?? [])].map((face) => face.getAttribute('data-emoji'));

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp />);
}

const pick = (label: string, option: string | RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const list = () => within(screen.getByRole('tabpanel', { name: 'List of managers' }));
const details = () => screen.getByRole('tabpanel', { name: /^(overview|plan|log|proof|questions|settings)$/ });
const pages = () => within(screen.getByRole('navigation', { name: 'Pages' }));

describe('the chat with a manager', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('keeps the chosen manager and the conversation on another page', () => {
    open('#/inbox');
    press('Open Statement import · Manager');
    pick('Manager to talk to', /^Run reliability/);
    askSuggested('Plan');
    fireEvent.click(pages().getByRole('button', { name: 'Statistics' }));
    const chat = within(screen.getByRole('dialog', { name: 'Run reliability · Manager' }));
    expect(chat.getByText('ND-26: working')).toBeInTheDocument();
    pick('Manager to talk to', /^Statement import/);
    expect(screen.queryByText('ND-26: working')).not.toBeInTheDocument();
  });

  it('says the same about the manager in its chat as in the list, and keeps the author short', () => {
    open('#/managers');
    press('Run reliability');
    fireEvent.click(pages().getByRole('button', { name: 'Knowledge' }));
    press('Open Run reliability · Manager');
    const picker = screen.getByRole('combobox', { name: 'Manager to talk to' });
    const caption = 'Run reliabilityFeature lead · Nightdokk';
    expect(picker).toHaveTextContent(caption);
    fireEvent.click(picker);
    expect(screen.getByRole('option', { name: /^Run reliability/ })).toHaveTextContent(caption);
    expect(within(screen.getByRole('dialog', { name: 'Run reliability · Manager' })).getByText('Manager')).toBeInTheDocument();
  });

  it('changes the emoji of the manager from the head of its chat, and leaves the list of managers closed', () => {
    open('#/inbox');
    press('Open Statement import · Manager');
    pick('Manager to talk to', /^Run reliability/);
    press('Change the emoji of Run reliability');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    press('rocket launch start');
    expect(emojisOf(screen.getByRole('button', { name: 'Change the emoji of Run reliability' }))).toEqual(['🚀']);
    expect(emojisOf(screen.getByRole('button', { name: 'Open Run reliability · Manager' }))).toEqual(['🚀']);
    fireEvent.click(screen.getByRole('combobox', { name: 'Manager to talk to' }));
    expect(screen.queryByRole('dialog', { name: 'Choose an emoji' })).not.toBeInTheDocument();
    expect(emojisOf(screen.getByRole('option', { name: /^Run reliability/ }))).toEqual(['🚀']);
    expect(emojisOf(screen.getByRole('option', { name: /^Statement import/ }))).toEqual(['🏦']);
  });

  it('offers the lead of every project on any page and answers as that lead', () => {
    open('#/statistics');
    press('Open Statement import · Manager');
    fireEvent.click(screen.getByRole('combobox', { name: 'Manager to talk to' }));
    const leads = screen.getAllByRole('option', { name: /lead ?Project lead$/ });
    expect(leads.map((option) => option.textContent.replace(/ ?lead ?Project lead$/, ''))).toEqual([
      'Nightdokk',
      'GrandCapital',
      'OrbitAudio',
    ]);
    fireEvent.click(screen.getByRole('option', { name: /^Nightdokk lead ?Project lead$/ }));
    const chat = () => within(screen.getByRole('dialog', { name: 'Nightdokk lead' }));
    expect(chat().getByText('Project lead')).toBeInTheDocument();
    press('Change the emoji of Nightdokk lead');
    press('rocket launch start');
    expect(emojisOf(screen.getByRole('button', { name: 'Open Nightdokk lead' }))).toEqual(['🚀']);
    const field = chat().getByRole('textbox', { name: 'Ask Nightdokk lead' });
    fireEvent.change(field, { target: { value: 'new goal: ship it' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(chat().getByText('Noted. Boards and managers are not built yet, so I only answer here.')).toBeInTheDocument();
  });

  it('starts a new manager from the chat and talks to it', () => {
    open('#/inbox');
    press('Open Statement import · Manager');
    pick('Manager to talk to', 'New manager');
    const dialog = within(screen.getByRole('dialog', { name: 'New manager' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Phone layout' } });
    fireEvent.change(dialog.getByRole('textbox', { name: 'Goal' }), { target: { value: 'Every page fits a phone.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create manager' }));
    expect(emojisOf(screen.getByRole('dialog', { name: 'Phone layout · Manager' }))).toEqual(['📱']);
  });

  it('talks to the manager opened in the list', () => {
    open('#/managers');
    press('Notification chimes');
    expect(screen.getByRole('button', { name: 'Open Notification chimes · Manager' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Notification chimes' })).toHaveTextContent('A burst of notifications plays one chime');
  });

  it('leaves an archived manager out of the chat', () => {
    open('#/managers/statement-import/settings');
    press('Archive the manager');
    expect(list().getByRole('button', { name: 'Statement import' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^Active/ }));
    expect(list().queryByRole('button', { name: 'Statement import' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open Run reliability · Manager' })).toBeInTheDocument();
  });

  it('stays with the manager you talk to when an archived one is restored', () => {
    open('#/managers/statement-import/settings');
    press('Archive the manager');
    press('Restore the manager');
    expect(screen.getByRole('region', { name: 'Statement import' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Run reliability · Manager' })).toBeInTheDocument();
  });

  it('does what a command of the page says, whatever words it has', () => {
    open('#/boards/brd-5');
    press('Open Notification chimes · Manager');
    fireEvent.change(screen.getByLabelText('Ask Notification chimes · Manager'), {
      target: { value: 'add task: Write the plan and what is out of scope' },
    });
    press('Send');
    expect(screen.getAllByRole('button', { name: /Write the plan and what is out of scope/ })).not.toHaveLength(0);
  });

  it('uses a changed skill of the profile in every manager that did not change it', () => {
    open('#/manager-setup');
    pick('Skill with the rules', 'repo-search');
    fireEvent.click(pages().getByRole('button', { name: 'Statistics' }));
    press('Open Statement import · Manager');
    askSuggested('Which profile?');
    expect(screen.getByRole('dialog', { name: 'Statement import · Manager' })).toHaveTextContent('by the rules in repo-search');
  });

  it('opens the chat with the manager of the board, and of prevention', () => {
    open('#/boards/brd-5');
    expect(screen.getByRole('button', { name: 'Open Notification chimes · Manager' })).toBeInTheDocument();
    fireEvent.click(pages().getByRole('button', { name: 'Prevention' }));
    expect(screen.getByRole('button', { name: 'Open Prevention · Manager' })).toBeInTheDocument();
  });

  it('goes back to the manager of the page when you open Experiments right after Prevention', () => {
    open('#/issues/tags');
    press('Open Prevention · Manager');
    pick('Manager to talk to', /^Statement import/);
    expect(screen.getByRole('dialog', { name: 'Statement import · Manager' })).toBeInTheDocument();
    fireEvent.click(pages().getByRole('button', { name: 'Experiments' }));
    expect(screen.getByRole('dialog', { name: 'Prevention · Manager' })).toBeInTheDocument();
  });

  it('opens the chat with the manager of the board that is shown when the project hides the one in the address', () => {
    open('#/boards/brd-2');
    expect(screen.getByRole('button', { name: 'Open Statement import · Manager' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('group', { name: 'Project filter' })).getByRole('button', { name: 'OrbitAudio' }));
    expect(screen.getByRole('button', { name: 'Open Notification chimes · Manager' })).toBeInTheDocument();
  });

  it('shows the news of a board only in the chat with its own manager', () => {
    const news = /has 1 task awaiting PR #218 review/;
    open('#/boards/brd-2');
    press(/^Open Statement import · Manager/);
    expect(within(screen.getByRole('dialog', { name: 'Statement import · Manager' })).getByText(news)).toBeInTheDocument();
    pick('Manager to talk to', /^Run reliability/);
    expect(within(screen.getByRole('dialog', { name: 'Run reliability · Manager' })).queryByText(news)).toBeNull();
  });

  it('changes the goal in the chat and writes it to the log', () => {
    open('#/managers/statement-import/overview');
    press('Open Statement import · Manager');
    fireEvent.change(screen.getByLabelText('Ask Statement import · Manager'), {
      target: { value: 'new goal: Statements in four currencies import.' },
    });
    press('Send');
    expect(screen.getByRole('region', { name: 'Statement import' })).toHaveTextContent('Statements in four currencies import.');
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(details()).toHaveTextContent('Changed the goal: Statements in four currencies import.');
  });

  it('gives every task the default profile when no skill is chosen', () => {
    open('#/manager-setup');
    pick('Skill with the rules', 'No skill');
    expect(screen.getByText('Every task gets')).toBeInTheDocument();
    press('Open Statement import · Manager');
    askSuggested('Which profile?');
    expect(screen.getByRole('dialog', { name: 'Statement import · Manager' })).toHaveTextContent(
      'Every task gets the default orchestrator profile',
    );
  });

  it('shows what the manager recommends on the question of a run', () => {
    open('#/run/run-105/chat');
    const recommended = screen.getByText('Manager recommends').closest('button');
    expect(recommended).toHaveTextContent('Keep full 6-decimal precision');
  });

  it('shows no advice of an archived manager', () => {
    open('#/managers/statement-import/settings');
    press('Archive the manager');
    act(() => {
      window.history.replaceState(null, '', '#/run/run-105/chat');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getAllByText(/Keep full 6-decimal precision/)).not.toHaveLength(0);
    expect(screen.queryByText('Manager recommends')).toBeNull();
  });

  it('listens in the language chosen for the managers, whichever manager it is', () => {
    const heard: string[] = [];
    vi.stubGlobal(
      'webkitSpeechRecognition',
      class {
        lang = '';
        start = () => heard.push(this.lang);
        stop = () => undefined;
        abort = () => undefined;
      },
    );
    open('#/manager-setup');
    pick('Language of the managers', 'Ukrainian');
    pick('Manager profile', 'Prevention');
    expect(screen.getByRole('combobox', { name: 'Language of the managers' })).toHaveTextContent('Ukrainian');
    press('Open Statement import · Manager');
    press('Start dictation');
    expect(heard).toEqual(['uk-UA']);
    vi.unstubAllGlobals();
  });

  it('writes your answers to the chat as one message', () => {
    open('#/managers/statement-import/questions');
    fireEvent.click(within(details()).getByRole('button', { name: /New ones, and the last three months/ }));
    press('Send 1 answer');
    press('Open Statement import · Manager');
    const chat = screen.getByRole('dialog', { name: 'Statement import · Manager' });
    expect(chat).toHaveTextContent('B) New ones, and the last three months');
    expect(chat).toHaveTextContent('I have your 1 answer');
  });

  it('keeps the last active manager, so the chat always has one', () => {
    open('#/managers');
    for (const name of ['Statement import', 'Notification chimes', 'Run reliability', 'Documentation', 'Prevention']) {
      fireEvent.click(screen.getByRole('tab', { name: /^Active/ }));
      fireEvent.click(list().getByRole('button', { name }));
      fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
      if (name === 'Prevention') expect(screen.getByRole('button', { name: 'Archive the manager' })).toBeDisabled();
      else press('Archive the manager');
    }
    expect(screen.getByRole('button', { name: 'Open Prevention · Manager' })).toBeInTheDocument();
  });
});
