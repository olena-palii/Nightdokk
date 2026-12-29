import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { managerName, type WorkspacePage } from '@/ui';
import { WORKSPACE_PAGES } from '@/ui/pageRegistry';
import { PrototypeApp } from './PrototypeShell';

const MAP_ENTRIES: Record<string, WorkspacePage> = {
  Inbox: 'inbox',
  Projects: 'projects',
  'Project docs': 'docs',
  Agents: 'agents',
  Sessions: 'sessions',
  Managers: 'managers',
  'Agents & Skills': 'library',
  Boards: 'boards',
  Issues: 'issues',
  Statistics: 'statistics',
  Knowledge: 'knowledge',
  Designs: 'designs',
  Experiments: 'experiments',
  Prevention: 'prevention',
  'Blind test': 'blind-tests',
};

const ONLY_ON_MAP: Record<string, WorkspacePage> = { 'Agent setup': 'stages', 'Manager setup': 'manager-setup', Settings: 'settings' };

const MANAGERS = [
  { hash: '#/knowledge', name: 'Knowledge Manager' },
  { hash: '#/inbox', name: 'Inbox Manager' },
  { hash: '#/agents/orchestrators', name: 'Agents Manager' },
  { hash: '#/boards', name: 'Boards Manager' },
  { hash: '#/issues/tags', name: 'Prevention Manager' },
  { hash: '#/experiments', name: 'Experiment Manager' },
] as const;

const agentIcons = (element: HTMLElement) => element.querySelectorAll('.agent-icon').length;

const pageOf = (element: HTMLElement) => element.querySelector('svg[data-page]')?.getAttribute('data-page');

describe('page icons and the agent icon', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '#/knowledge';
  });

  it('shows a distinct destination icon for every Map entry', () => {
    render(<PrototypeApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    const map = within(screen.getByRole('navigation', { name: 'Main' }));
    for (const [label, page] of Object.entries({ ...MAP_ENTRIES, ...ONLY_ON_MAP })) {
      const button = map.getByRole('button', { name: label });
      expect(pageOf(button), label).toBe(page);
      expect(agentIcons(button)).toBe(0);
      expect(button).toHaveTextContent(label);
    }
  });

  it('shows every page at once in the sidebar, with its icon and the open page marked', () => {
    render(<PrototypeApp />);
    const pages = within(screen.getByRole('navigation', { name: 'Pages' }));
    expect(pages.getAllByRole('button')).toHaveLength(Object.keys(MAP_ENTRIES).length);
    for (const [label, page] of Object.entries(MAP_ENTRIES)) {
      const button = pages.getByRole('button', { name: label });
      expect(pageOf(button), label).toBe(page);
      expect(agentIcons(button)).toBe(0);
    }
    expect(pages.getByRole('button', { name: 'Knowledge' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(pages.getByRole('button', { name: 'Statistics' }));
    expect(pages.getByRole('button', { name: 'Statistics' })).toHaveAttribute('aria-current', 'page');
  });

  it('gathers the setup pages in one section of the Map and marks their place in the sidebar', () => {
    render(<PrototypeApp />);
    const current = () =>
      within(screen.getByRole('navigation', { name: 'Pages' }))
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-current') === 'page')
        .map((button) => button.getAttribute('aria-label'));
    const setup = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
      return within(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('region', { name: 'Setup' }));
    };
    const start = () =>
      within(screen.getByRole('navigation', { name: 'Pages' }))
        .getAllByRole('button')
        .slice(0, 3);
    expect(start().map((button) => button.getAttribute('aria-label'))).toEqual(['Inbox', 'Designs', 'Knowledge']);
    const labels = setup()
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(labels).toEqual(['Agent setup', 'Manager setup', 'Agents & Skills', 'Settings']);
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    for (const [label, places] of Object.entries({ 'Agent setup': ['Agents'], 'Manager setup': ['Managers'], Settings: [] })) {
      fireEvent.click(setup().getByRole('button', { name: label }));
      expect(screen.getByRole('heading', { name: label, level: 1 })).toBeVisible();
      expect(current(), label).toEqual(places);
    }
  });

  it('keeps the active page name out of the banner', () => {
    render(<PrototypeApp />);
    const banner = screen.getByRole('banner', { name: 'Nightdokk' });
    expect(banner).toHaveTextContent('Nightdokk');
    expect(banner).not.toHaveTextContent('Knowledge');
    expect(agentIcons(banner)).toBe(0);
  });

  it.each(MANAGERS)('shows the agent icon of the $name in the footer, the drawer head and its messages', ({ hash, name }) => {
    window.location.hash = hash;
    render(<PrototypeApp />);
    const launcher = screen.getByRole('button', { name: `Open ${name}` });
    expect(agentIcons(launcher)).toBe(1);
    fireEvent.click(launcher);
    const drawer = screen.getByRole('dialog', { name });
    expect(agentIcons(drawer)).toBeGreaterThanOrEqual(2);
  });

  it('lists every page of the registry in the Map', () => {
    expect([...WORKSPACE_PAGES].sort()).toEqual(Object.values({ ...MAP_ENTRIES, ...ONLY_ON_MAP }).sort());
  });

  it('shows no manager button on a page without a manager', () => {
    window.location.hash = '#/statistics/overview';
    render(<PrototypeApp />);
    expect(() => managerName('statistics')).toThrow();
    expect(screen.queryByRole('button', { name: /^Open .* Manager$/ })).toBeNull();
    expect(document.querySelector('.manager-launcher')?.childElementCount).toBe(0);
  });

  it('shows the agent icon in the chat of a run and none in the table', () => {
    window.location.hash = '#/agents/requests/run-105/chat';
    render(<PrototypeApp />);
    expect(agentIcons(screen.getByRole('region', { name: 'Session chat' }))).toBeGreaterThan(0);
    expect(agentIcons(screen.getByRole('table'))).toBe(0);
  });
});
