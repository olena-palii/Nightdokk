import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { managerName, ownerOf, type NavPage } from '@/ui';
import { runAgent } from '@/domain/runAgents';
import { PAGE_OWNERS } from '@/ui/crewRegistry';
import { PrototypeApp } from './PrototypeShell';

const MAP_ENTRIES: Record<string, NavPage> = {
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

const ONLY_ON_MAP: Record<string, NavPage> = { 'Agent setup': 'stages', Settings: 'settings' };

const MANAGERS = [
  { hash: '#/knowledge', page: 'knowledge', name: 'Quill · Knowledge Manager' },
  { hash: '#/inbox', page: 'inbox', name: 'Pip · Inbox Manager' },
  { hash: '#/agents/orchestrators', page: 'agents', name: 'Byte · Agents Manager' },
  { hash: '#/boards', page: 'boards', name: 'Ember · Boards Manager' },
  { hash: '#/issues/tags', page: 'prevention', name: 'Scout · Prevention Manager' },
  { hash: '#/experiments', page: 'experiments', name: 'Nova · Experiment Manager' },
] as const;

const memberOf = (element: HTMLElement) => element.querySelector('svg[data-member]')?.getAttribute('data-member');

const pageOf = (element: HTMLElement) => element.querySelector('svg[data-page]')?.getAttribute('data-page');

describe('page icons and manager portraits', () => {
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
      expect(memberOf(button)).toBeUndefined();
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
      expect(memberOf(button)).toBeUndefined();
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
    expect(labels).toEqual(['Agent setup', 'Agents & Skills', 'Settings']);
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    for (const [label, places] of Object.entries({ 'Agent setup': ['Agents'], Settings: [] })) {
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
    expect(memberOf(banner)).toBeUndefined();
  });

  it.each(MANAGERS)('gives the $name the portrait of its page in the footer, the drawer head and its messages', ({ hash, page, name }) => {
    window.location.hash = hash;
    render(<PrototypeApp />);
    const owner = ownerOf(page);
    const launcher = screen.getByRole('button', { name: `Open ${name}` });
    expect(memberOf(launcher)).toBe(owner);
    fireEvent.click(launcher);
    const drawer = screen.getByRole('dialog', { name });
    const portraits = [...drawer.querySelectorAll('svg[data-member]')].map((svg) => svg.getAttribute('data-member'));
    expect(portraits.length).toBeGreaterThanOrEqual(2);
    expect(new Set(portraits)).toEqual(new Set([owner]));
  });

  it('keeps one owner for every page of the registry', () => {
    expect(Object.keys(PAGE_OWNERS).sort()).toEqual([...new Set([...Object.values(MAP_ENTRIES), 'stages'])].sort());
  });

  it('shows no manager button on a page without a manager', () => {
    window.location.hash = '#/statistics/overview';
    render(<PrototypeApp />);
    expect(() => managerName('statistics')).toThrow();
    expect(screen.queryByRole('button', { name: /^Open .* Manager$/ })).toBeNull();
    expect(document.querySelector('.manager-launcher')?.childElementCount).toBe(0);
  });

  it('gives every run one agent from the roster, and shows the reviewer as the lead during Agent review', () => {
    const run = { agent: 'Nori', stage: 'implement', status: { state: 'running' } } as const;
    expect(runAgent(run).name).toBe('Nori');
    expect(runAgent({ ...run, stage: 'review' }).name).toBe('Dusk');
    expect(runAgent({ ...run, stage: 'review', status: { state: 'completed' } }).name).toBe('Nori');
  });
});
