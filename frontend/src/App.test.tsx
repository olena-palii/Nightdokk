import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAppearance } from '@/features/appearance/appearance';
import { App } from './App';

let autoBackup: boolean;
let runs: unknown[];
let remoteAccess: { enabled: boolean; on_this_computer: boolean; devices: unknown[] };

const LINK = 'http://192.168.1.20:5180/connect/code';

const tablet = {
  id: 'tablet',
  name: 'iPad, Safari',
  connected_at: '2026-01-01T10:00:00Z',
  last_seen_at: '2026-01-01T10:00:00Z',
  this_device: false,
};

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
    remoteAccess = { enabled: false, on_this_computer: true, devices: [] };
    window.localStorage.clear();
    window.location.hash = '';
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/runs')) return reply(runs);
      if (url === '/api/remote-access/links')
        return reply({ device_id: tablet.id, url: LINK, expires_at: new Date(Date.now() + 600_000).toISOString() }, 201);
      if (url.startsWith('/api/remote-access')) {
        if (init?.method === 'PUT') remoteAccess = { ...remoteAccess, ...(JSON.parse(init.body as string) as { enabled: boolean }) };
        if (init?.method === 'DELETE') remoteAccess = { ...remoteAccess, devices: [] };
        return reply(remoteAccess);
      }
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

  it('turns remote access on, makes a link, and hides the link once a device used it', async () => {
    window.location.hash = '#/settings/remote-access';
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Devices on your home network', checked: false }));
    fireEvent.click(await screen.findByRole('button', { name: 'Connect device' }));
    expect(await screen.findByRole('textbox', { name: 'One-time link' })).toHaveValue(LINK);
    expect(screen.getByRole('img', { name: 'QR code of the one-time link' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /connected device/ })).not.toBeInTheDocument();

    remoteAccess = { ...remoteAccess, devices: [{ ...tablet, id: 'phone', name: 'iPhone, Safari' }] };
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole('textbox', { name: 'One-time link' })).toBeInTheDocument();

    remoteAccess = { ...remoteAccess, devices: [tablet] };
    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(screen.queryByRole('textbox', { name: 'One-time link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'QR code of the one-time link' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 connected device' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove all devices' }));
    expect(await screen.findByText('No device is connected.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'One-time link' })).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('removes every device from the computer', async () => {
    window.location.hash = '#/settings/remote-access';
    remoteAccess = { enabled: true, on_this_computer: true, devices: [tablet, { ...tablet, id: 'phone', name: 'iPhone, Safari' }] };
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove all devices' }));
    expect(await screen.findByText('No device is connected.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove all devices' })).not.toBeInTheDocument();
  });

  it('lets a connected device see the devices and remove them only all at once', async () => {
    remoteAccess = { enabled: true, on_this_computer: false, devices: [{ ...tablet, this_device: true }] };
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '1 connected device' }));
    expect(await screen.findByText('This device')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove all devices' })).toBeEnabled();
    expect(screen.getByRole('switch', { name: 'Devices on your home network' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Connect device' })).not.toBeInTheDocument();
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
