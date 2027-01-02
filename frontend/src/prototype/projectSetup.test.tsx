import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLONE_DELAY_MS } from '@/mocks/cloneRemote';
import { pressBack } from '@/test/pressBack';
import { PrototypeApp } from './PrototypeShell';

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp />);
}

function go(hash: string) {
  window.history.pushState(null, '', hash);
  fireEvent(window, new PopStateEvent('popstate'));
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pick = (label: string, option: string | RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const value = (label: string) => screen.getByRole('combobox', { name: label }).textContent;
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const card = (name: string) => within(screen.getByRole('region', { name }));
const decide = (position: string) => fireEvent.click(card('Who decides').getByRole('button', { name: position }));

describe('Project setup', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('opens from Home for the project of the lead shown there, and leads back', async () => {
    open('#/home');
    press('Setup');
    expect(title()).toBe('Project setup');
    expect(value('Project')).toBe('Nightdokk');
    await pressBack('← Back to Home');
    expect(title()).toBe('Home');
  });

  it.each(['#/lead-setup/orbit-audio', '#/manager-setup', '#/manager-setup/Prevention'])('is where the old address %s leads', (hash) => {
    open(hash);
    expect(title()).toBe('Project setup');
    expect(value('Project')).toBe(hash.includes('orbit') ? 'OrbitAudio' : 'Nightdokk');
  });

  it('says when there is no such project', () => {
    open('#/project-setup/unknown');
    expect(screen.getByText('There is no such project.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Who decides' })).not.toBeInTheDocument();
  });

  it('asks once who decides, and lists what Auto leaves to you', () => {
    open('#/project-setup/nightdokk');
    expect(card('Who decides').getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
    expect(card('Who decides').getAllByRole('listitem')).toHaveLength(5);
    decide('Always you');
    expect(card('Who decides').getByText('Everything waits for you.')).toBeInTheDocument();
    expect(card('Who decides').queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('counts a change at once, and only for its project', () => {
    open('#/project-setup/nightdokk');
    pick('Effort of the lead', /^Low/);
    decide('Always you');
    pick('Project', 'OrbitAudio');
    expect(value('Effort of the lead')).toMatch(/^Medium/);
    expect(card('Who decides').getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
    pick('Project', 'Nightdokk');
    expect(value('Effort of the lead')).toMatch(/^Low/);
    expect(card('Who decides').getByRole('button', { name: 'Always you' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('gives every manager of a project one effort and one number of runs, and leaves other projects alone', () => {
    open('#/project-setup/nightdokk');
    pick('Effort of the managers', /^High/);
    const runs = () => screen.getByRole('spinbutton', { name: 'Runs at once for one manager' });
    fireEvent.change(runs(), { target: { value: '2' } });
    fireEvent.blur(runs());
    go('#/managers/run-reliability/settings');
    expect(screen.queryByRole('combobox', { name: 'Effort' })).not.toBeInTheDocument();
    go('#/boards/brd-1');
    press('Open Run reliability · Manager');
    expect(value('Effort of Run reliability')).toBe('High');
    fireEvent.click(screen.getByRole('combobox', { name: 'Effort of Run reliability' }));
    expect(screen.getByRole('listbox')).toHaveAccessibleDescription('Counts for every manager of this project.');
    go('#/project-setup/grand-capital');
    expect(value('Effort of the managers')).toMatch(/^Medium/);
    expect(runs()).toHaveValue('3');
  });

  it('keeps one effort for the lead, set in its chat or on the page', () => {
    open('#/statistics');
    press('Open Statement import · Manager');
    pick('Manager to talk to', /^Nightdokk lead/);
    pick('Effort of Nightdokk lead', 'High');
    fireEvent.click(screen.getByRole('combobox', { name: 'Effort of Nightdokk lead' }));
    expect(screen.getByRole('listbox')).not.toHaveAccessibleDescription();
    go('#/project-setup/nightdokk');
    expect(value('Effort of the lead')).toMatch(/^High/);
  });

  it('adds a skill from Agents & Skills and takes one off, for the lead only', () => {
    open('#/project-setup/nightdokk');
    const lead = () => within(screen.getByRole('list', { name: 'Skills of the lead' }));
    expect(lead().getByRole('link', { name: 'repo-search' })).toBeInTheDocument();
    press('Add a skill to the lead');
    fireEvent.click(screen.getByRole('menuitem', { name: 'design-review' }));
    expect(lead().getByRole('link', { name: 'design-review' })).toBeInTheDocument();
    press('Remove repo-search from the lead');
    expect(lead().queryByRole('link', { name: 'repo-search' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Skills of the managers' })).getByRole('link', { name: 'repo-search' })).toBeVisible();
  });

  it('names the model of a helper, and lets it have a model of its own', () => {
    open('#/project-setup/nightdokk');
    expect(card('Helper agents').getAllByText('Model: Default (Opus)')).not.toHaveLength(0);
    pick('Model for Bug investigator', /^GPT Sol/);
    expect(value('Model for Bug investigator')).toMatch(/^GPT Sol/);
    expect(card('Helper agents').getByText(/^Model: GPT Sol/)).toBeInTheDocument();
  });

  it('switches off every helper but the design reviewer, and adds one from Agents & Skills', () => {
    open('#/project-setup/nightdokk');
    expect(screen.queryByRole('switch', { name: 'Enable Design reviewer' })).not.toBeInTheDocument();
    const researcher = screen.getByRole('switch', { name: 'Enable Researcher' });
    fireEvent.click(researcher);
    expect(researcher).toHaveAttribute('aria-checked', 'false');
    press('Add helper agent');
    pick('New helper agent', 'architect');
    press('Add');
    expect(screen.getByRole('heading', { name: 'architect', level: 3 })).toBeInTheDocument();
    pick('Agent for architect', 'planner');
    expect(screen.getByRole('heading', { name: 'planner', level: 3 })).toBeInTheDocument();
    press('Add helper agent');
    pick('New helper agent', 'architect');
    press('Add');
    expect(screen.getByRole('heading', { name: 'architect', level: 3 })).toBeInTheDocument();
  });

  it('leaves a clear design to the lead with Auto, and names who approved it', () => {
    open('#/home');
    expect(screen.queryByRole('button', { name: 'Read: Sort the inbox with the keyboard' })).not.toBeInTheDocument();
    go('#/designs');
    expect(within(screen.getByRole('row', { name: /design-38/ })).getByText('Approved by Nightdokk lead')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('row', { name: /design-38/ }));
    expect(screen.getByText(/^Nightdokk lead approved this text/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
  });

  it('decides the waiting questions at once when the agents decide everything', () => {
    open('#/project-setup/nightdokk');
    decide('Always the agents');
    go('#/designs/design-34');
    expect(screen.getByText(/^Nightdokk lead approved this text/)).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Text of the design' })).toHaveTextContent('Choices of the lead');
  });

  it('is where the settings of a lead and of a manager of a board lead', () => {
    open('#/manager/lead-nightdokk/settings');
    fireEvent.click(screen.getByRole('link', { name: 'Project setup' }));
    expect(value('Project')).toBe('Nightdokk');
    go('#/managers/statement-import/settings');
    fireEvent.click(screen.getByRole('link', { name: 'Project setup' }));
    expect(value('Project')).toBe('GrandCapital');
  });

  it('opens from Managers for the project of the manager shown there', () => {
    open('#/managers/statement-import');
    press('Setup');
    expect(value('Project')).toBe('GrandCapital');
  });

  it('is copied once to a new project that starts like another one', () => {
    vi.useFakeTimers();
    open('#/projects');
    fireEvent.change(screen.getByRole('textbox', { name: 'Git remote' }), { target: { value: 'git@host:owner/new-game.git' } });
    pick('Start like', 'GrandCapital');
    press('Clone project');
    act(() => {
      vi.advanceTimersByTime(CLONE_DELAY_MS);
    });
    vi.useRealTimers();
    go('#/project-setup/new-game');
    expect(card('Who decides').getByRole('button', { name: 'Always you' })).toHaveAttribute('aria-pressed', 'true');
    expect(value('Effort of the lead')).toMatch(/^High/);
  });

  it('is not where Prevention is set: it keeps its own effort, and has no profile to choose', () => {
    open('#/managers/prevention/settings');
    expect(screen.queryByRole('link', { name: 'Project setup' })).not.toBeInTheDocument();
    expect(screen.queryByText('Profile')).not.toBeInTheDocument();
    expect(screen.getByText('It uses Opus, set in Settings, Models.')).toBeInTheDocument();
    pick('Effort', /^High/);
    expect(value('Effort')).toMatch(/^High/);
  });
});
