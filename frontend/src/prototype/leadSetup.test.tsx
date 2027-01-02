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

  it('gives the lead only an effort, because its model is set in Settings', () => {
    open('#/lead-setup/nightdokk');
    expect(screen.queryByRole('combobox', { name: 'Project lead model' })).not.toBeInTheDocument();
    expect(value('Project lead effort')).toMatch(/^Medium/);
    pick('Lead profile', 'Game development');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(value('Lead profile')).toBe('Game development');
  });

  it('counts a change for every project with the profile, and a copy changes only one', () => {
    open('#/lead-setup/nightdokk');
    pick('Project lead effort', /^Low/);
    window.history.pushState(null, '', '#/lead-setup/orbit-audio');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(value('Project lead effort')).toMatch(/^Low/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name of the new lead profile' }), { target: { value: 'Audio' } });
    press('Save as profile');
    pick('Project lead effort', /^High/);
    expect(value('Lead profile')).toBe('Audio');
    pick('Lead profile', 'Coding');
    expect(value('Project lead effort')).toMatch(/^Low/);
  });

  it('names the default of the lead block and the project on a helper, and lets it have a model of its own', () => {
    open('#/lead-setup/nightdokk');
    expect(value('Model for Bug investigator')).toBe('Default (Opus)');
    pick('Model for Bug investigator', /^GPT Sol/);
    expect(value('Model for Bug investigator')).toMatch(/^GPT Sol/);
    expect(screen.queryByRole('combobox', { name: /^Fallback/ })).not.toBeInTheDocument();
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

  it('gives a manager only an effort, and names the model that Settings has for it', () => {
    open('#/managers/run-reliability/settings');
    expect(screen.queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument();
    expect(screen.getByText('It uses Opus, set in Settings, Models.')).toBeInTheDocument();
    expect(value('Effort')).toMatch(/^Medium/);
  });
});
