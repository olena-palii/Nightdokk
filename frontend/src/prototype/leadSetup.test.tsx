import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { pressBack } from '@/test/pressBack';
import { PrototypeApp } from './PrototypeShell';

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp />);
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pick = (label: string, option: string | RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const value = (label: string) => screen.getByRole('combobox', { name: label }).textContent;

describe('Lead setup', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('opens from Home for the lead shown there, and leads back', async () => {
    open('#/home');
    press('Setup');
    expect(screen.getByRole('heading', { name: 'Lead setup', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('How the lead of Nightdokk works.')).toBeInTheDocument();
    await pressBack('← Back to Home');
    expect(screen.getByRole('heading', { name: 'Home', level: 1 })).toBeInTheDocument();
  });

  it('asks before the lead moves to another company, and only then changes it', () => {
    open('#/lead-setup/nightdokk');
    pick('Project lead model', /^Sonnet/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    pick('Project lead model', /^GPT Sol/);
    const question = () => within(screen.getByRole('dialog', { name: 'Change from Claude to Codex?' }));
    fireEvent.click(question().getByRole('button', { name: 'Cancel' }));
    expect(value('Project lead model')).toMatch(/^Sonnet/);
    pick('Project lead model', /^GPT Sol/);
    fireEvent.click(question().getByRole('button', { name: 'Change company' }));
    expect(value('Project lead model')).toMatch(/^GPT Sol/);
  });

  it('counts a change for every project with the profile, and a copy changes only one', () => {
    open('#/lead-setup/nightdokk');
    pick('Project lead model', /^Haiku/);
    window.history.pushState(null, '', '#/lead-setup/orbit-audio');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(value('Project lead model')).toMatch(/^Haiku/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name of the new lead profile' }), { target: { value: 'Audio' } });
    press('Save as profile');
    pick('Project lead model', /^Opus/);
    expect(value('Lead profile')).toBe('Audio');
    pick('Lead profile', 'Coding');
    expect(value('Project lead model')).toMatch(/^Haiku/);
  });

  it('asks before another profile moves the lead to another company', () => {
    open('#/lead-setup/nightdokk');
    const question = () => within(screen.getByRole('dialog', { name: 'Change from Claude to Codex?' }));
    pick('Lead profile', 'Game development');
    fireEvent.click(question().getByRole('button', { name: 'Cancel' }));
    expect(value('Lead profile')).toBe('Coding');
    pick('Lead profile', 'Game development');
    fireEvent.click(question().getByRole('button', { name: 'Change company' }));
    expect(value('Lead profile')).toBe('Game development');
  });

  it('offers a helper only fallbacks of another company, and drops one its new model makes the same', () => {
    open('#/lead-setup/nightdokk');
    fireEvent.click(screen.getByRole('combobox', { name: 'Fallback for Researcher' }));
    const offered = screen.getAllByRole('option').map((option) => option.textContent);
    expect(offered[0]).toBe('None, wait');
    expect(offered.filter((name) => /Opus|Sonnet|Haiku/.test(name))).toEqual([]);
    fireEvent.click(screen.getByRole('option', { name: /^GPT Sol/ }));
    pick('Model for Researcher', /^Gemini/);
    expect(value('Fallback for Researcher')).toMatch(/^GPT Sol/);
    pick('Model for Researcher', /^GPT Sol/);
    expect(value('Fallback for Researcher')).toBe('None, wait');
  });

  it('has a Picture maker with its own agent and skill, which you can switch off', () => {
    open('#/lead-setup/nightdokk');
    expect(value('Model for Picture maker')).toMatch(/^Sonnet/);
    expect(value('Agent for Picture maker')).toBe('picture-maker');
    const skills = within(screen.getByRole('group', { name: 'Skills for Picture maker' }));
    expect(skills.getByRole('button', { name: 'design-pictures' })).toHaveAttribute('aria-pressed', 'true');
    const enabled = screen.getByRole('switch', { name: 'Enable Picture maker' });
    fireEvent.click(enabled);
    expect(enabled).toHaveAttribute('aria-checked', 'false');
  });

  it('keeps one effort for the lead, set in its chat or on its page', () => {
    open('#/statistics');
    press('Open Statement import · Manager');
    pick('Manager to talk to', /^Nightdokk lead/);
    pick('Effort of Nightdokk lead', 'High');
    window.history.pushState(null, '', '#/lead-setup/nightdokk');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(value('Project lead effort')).toBe('High');
  });

  it('switches off every helper but the design reviewer, and adds one from Agents & Skills', () => {
    open('#/lead-setup/nightdokk');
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
    window.history.pushState(null, '', '#/designs');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(within(screen.getByRole('row', { name: /design-38/ })).getByText('Approved by Nightdokk lead')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('row', { name: /design-38/ }));
    expect(screen.getByText(/^Nightdokk lead approved this text/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
  });

  it('decides the waiting questions at once when every design is left to the lead', () => {
    open('#/lead-setup/nightdokk');
    const approvers = within(screen.getByRole('group', { name: 'Who approves designs' }));
    fireEvent.click(approvers.getByRole('button', { name: 'Always the lead' }));
    window.history.pushState(null, '', '#/designs/design-34');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(screen.getByText(/^Nightdokk lead approved this text/)).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Text of the design' })).toHaveTextContent('Choices of the lead');
  });

  it('shows the lead profile on the settings of the lead, not a model of its own', () => {
    open('#/manager/lead-nightdokk/settings');
    expect(screen.queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Coding' }));
    expect(screen.getByRole('heading', { name: 'Lead setup', level: 1 })).toBeInTheDocument();
  });

  it('asks a manager too before its model moves to another company', () => {
    open('#/managers/run-reliability/settings');
    pick('Model', /^Gemini/);
    expect(screen.getByRole('dialog', { name: 'Change from Claude to Antigravity?' })).toBeInTheDocument();
  });
});
