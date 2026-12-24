import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAppearance } from '@/features/appearance/appearance';
import { App } from './App';

let autoBackup: boolean;
let runs: unknown[];

const waitingRun = {
  kind: 'workflow',
  id: '1',
  title: 'Fix the build',
  state: 'waiting_input',
  reason: null,
  stage: 'work',
  current_step_id: 'plan',
  usage: { input_tokens: 10, output_tokens: 5, cache_read_tokens: 0, cache_write_tokens: 0 },
  created_at: '2026-01-01T10:00:00Z',
  started_at: '2026-01-01T10:00:00Z',
  finished_at: null,
  updated_at: '2026-01-01T10:05:00Z',
};

function reply(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

async function openSettings() {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  await screen.findByRole('heading', { name: 'Settings' });
}

describe('the product Settings page', () => {
  beforeEach(() => {
    autoBackup = false;
    runs = [];
    window.localStorage.clear();
    window.location.hash = '';
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/runs')) return reply(runs);
      if (init?.method === 'PUT') autoBackup = (JSON.parse(init.body as string) as { auto_backup: boolean }).auto_backup;
      return reply({ auto_backup: autoBackup });
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('saves daily backups through the API and shows them on again after a reload', async () => {
    await openSettings();
    fireEvent.click(await screen.findByRole('switch', { name: 'Daily backups', checked: false }));
    await screen.findByRole('switch', { name: 'Daily backups', checked: true });

    cleanup();
    render(<App />);

    expect(await screen.findByRole('switch', { name: 'Daily backups', checked: true })).toBeInTheDocument();
  });

  it('switches to the dark theme in Settings and remembers it', async () => {
    await openSettings();
    fireEvent.click(screen.getByRole('combobox', { name: 'Light or dark' }));
    fireEvent.click(screen.getByRole('option', { name: 'Dark' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('combobox', { name: 'Light or dark' })).toHaveTextContent('Dark');
    expect(readAppearance()).toBe('dark');
  });

  it('says the change was not saved, and why, when the backend cannot make the copy', async () => {
    await openSettings();
    const toggle = await screen.findByRole('switch', { name: 'Daily backups', checked: false });
    vi.stubGlobal('fetch', () => reply({ detail: 'The backup folder could not be written: disk full' }, 503));
    fireEvent.click(toggle);
    expect(await screen.findByRole('alert')).toHaveTextContent('disk full');
    expect(toggle).not.toBeChecked();
  });

  it('leads back to the start page from Settings', async () => {
    await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Home' }));
    expect(await screen.findByRole('heading', { name: 'Your watch' })).toBeInTheDocument();
  });

  it('says an unknown address has no page instead of showing the start page', () => {
    window.location.hash = '#/nowhere';
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('lists the runs, counts those that need you in the page title, and keeps the filter in the address', async () => {
    runs = [waitingRun];
    window.location.hash = '#/agents/orchestrators?filter=needs-you';
    render(<App />);
    expect(await screen.findByText('Waiting for your approval of step plan')).toBeInTheDocument();
    await act(async () => {});
    expect(document.title).toBe('(1) Nightdokk');
    expect(screen.getByRole('button', { name: 'Needs you', pressed: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finished', pressed: false }));
    expect(window.location.hash).toBe('#/agents/orchestrators?filter=finished');
  });

  it('says there is no live connection when the runs cannot be read', async () => {
    window.location.hash = '#/agents/orchestrators';
    vi.stubGlobal('fetch', () => reply({ detail: 'down' }, 503));
    render(<App />);
    expect(await screen.findByText(/No live connection/)).toBeInTheDocument();
  });
});
