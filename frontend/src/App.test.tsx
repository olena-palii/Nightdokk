import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAppearance } from '@/features/appearance/appearance';
import { chooseDesign, startDesign } from '@/features/appearance/design';
import { App } from './App';

let settings: Record<string, unknown>;
let runs: unknown[];
let remoteAccess: {
  enabled: boolean;
  available: boolean;
  problem: string | null;
  unused_link: string | null;
  on_this_computer: boolean;
  devices: unknown[];
};

const LINK = 'http://192.168.1.20:5180/connect/code';

const tablet = {
  id: 'tablet',
  name: 'iPad, Safari',
  connected_at: '2026-01-01T10:00:00Z',
  last_seen_at: '2026-01-01T10:00:00Z',
  this_device: false,
};

const currentVersion = {
  state: 'up_to_date',
  commit: '5d37bf2a6c9e10843bd7f5e2c0a9164837fe5b2d',
  short_commit: '5d37bf2',
  has_local_changes: false,
  ahead: 0,
  behind: 0,
  missing: [],
  checked_at: '2026-01-01T10:00:00Z',
  installation: {
    phase: 'none',
    step: null,
    short_commit: null,
    problem: null,
    finished_at: null,
    start_again: false,
    build_image: false,
    blocked: null as string | null,
  },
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
    settings = {
      '/api/settings/backup': { auto_backup: false },
      '/api/settings/theme': { default_theme: null },
      '/api/updates': currentVersion,
    };
    runs = [];
    remoteAccess = { enabled: false, available: false, problem: null, unused_link: null, on_this_computer: true, devices: [] };
    window.localStorage.clear();
    window.location.hash = '';
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/runs')) return reply(runs);
      if (url === '/api/remote-access/links') {
        remoteAccess = { ...remoteAccess, unused_link: tablet.id };
        return reply({ device_id: tablet.id, url: LINK, expires_at: new Date(Date.now() + 600_000).toISOString() }, 201);
      }
      if (url.startsWith('/api/remote-access')) {
        if (init?.method === 'PUT') {
          const { enabled } = JSON.parse(init.body as string) as { enabled: boolean };
          remoteAccess = { ...remoteAccess, enabled, available: enabled };
        }
        if (init?.method === 'DELETE') remoteAccess = { ...remoteAccess, devices: [] };
        return reply(remoteAccess);
      }
      if (init?.method === 'PUT') settings[url] = JSON.parse(init.body as string);
      return reply(settings[url]);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('saves daily backups through the API and shows them on again after a reload', async () => {
    await openSettings();
    fireEvent.click(await screen.findByRole('switch', { name: 'Daily backups', checked: false }));
    await screen.findByRole('switch', { name: 'Daily backups', checked: true });

    cleanup();
    render(<App />);

    expect(await screen.findByRole('switch', { name: 'Daily backups', checked: true })).toBeInTheDocument();
  });

  it('shows the running version in the map and opens the missing commits from there', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
    expect(screen.getByText('5d37bf2')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Up to date' })).not.toBeInTheDocument();

    const missing = [{ commit: 'c41e7a95d20b', short_commit: 'c41e7a9', title: 'fix: repair the list' }];
    settings['/api/updates'] = { ...currentVersion, state: 'behind', behind: 120, missing };
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    const link = screen.getByRole('link', { name: '120 commits behind main' });
    expect(link).toHaveAttribute('href', '#/settings/update');
    fireEvent.click(link);
    act(() => {
      window.location.hash = '#/settings/update';
    });

    expect(await screen.findByRole('region', { name: 'Missing commits' })).toHaveTextContent('c41e7a9fix: repair the list');
    expect(screen.getByText('The newest 1 of 120 commits.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  it('stops saying the version is up to date when Nightdokk does not answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/update';
    render(<App />);
    expect(await screen.findByText('Up to date')).toBeInTheDocument();

    vi.stubGlobal('fetch', () => reply({ detail: 'It is stopping' }, 503));
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(screen.getByRole('alert')).toHaveTextContent('The version is unavailable: It is stopping');
    expect(screen.queryByText('Up to date')).not.toBeInTheDocument();
  });

  it('stops saying the version is up to date when a request gets no answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/update';
    render(<App />);
    expect(await screen.findByText('Up to date')).toBeInTheDocument();

    vi.stubGlobal(
      'fetch',
      (_: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
        }),
    );
    await act(() => vi.advanceTimersByTimeAsync(18_000));

    expect(screen.getByRole('alert')).toHaveTextContent('The version is unavailable: Nightdokk does not answer');
    expect(screen.queryByText('Up to date')).not.toBeInTheDocument();
  });

  it('switches to the dark theme in Settings and remembers it', async () => {
    await openSettings();
    fireEvent.click(screen.getByRole('combobox', { name: 'Light or dark' }));
    fireEvent.click(screen.getByRole('option', { name: 'Dark' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('combobox', { name: 'Light or dark' })).toHaveTextContent('Dark');
    expect(readAppearance()).toBe('dark');
  });

  it('opens a browser without a choice of its own in the saved default theme', async () => {
    startDesign();
    await openSettings();
    const save = screen.getByRole('button', { name: 'Save current as default' });
    fireEvent.click(screen.getByRole('combobox', { name: 'Theme' }));
    fireEvent.click(screen.getByRole('option', { name: 'Signal' }));
    await screen.findByText(/^Harbor\. Every browser/);
    fireEvent.click(save);
    expect(await screen.findByText('Default theme: Signal')).toBeInTheDocument();
    expect(save).toBeDisabled();

    cleanup();
    window.localStorage.clear();
    startDesign();
    expect(document.documentElement).toHaveAttribute('data-design', 'harbor');
    render(<App />);
    await screen.findByText(/^Signal\. Every browser/);
    expect(await within(screen.getByRole('combobox', { name: 'Theme' })).findByText('Signal')).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('data-design', 'signal');
  });

  it("keeps this browser's own theme when the default is another one", async () => {
    settings['/api/settings/theme'] = { default_theme: 'signal' };
    chooseDesign('shift-log');
    await openSettings();
    await screen.findByText(/^Signal\. Every browser/);
    expect(screen.getByRole('button', { name: 'Save current as default' })).toBeEnabled();
    expect(document.documentElement).toHaveAttribute('data-design', 'shift-log');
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

    remoteAccess = { ...remoteAccess, unused_link: null, devices: [tablet] };
    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(screen.queryByRole('textbox', { name: 'One-time link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'QR code of the one-time link' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 connected device' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove all devices' }));
    expect(await screen.findByText('No device is connected.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'One-time link' })).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('counts down the time of a link, says when it expired, and starts again with a new link', async () => {
    window.location.hash = '#/settings/remote-access';
    remoteAccess = { enabled: true, available: true, problem: null, unused_link: null, on_this_computer: true, devices: [] };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect device' }));
    expect(await screen.findByRole('timer')).toHaveTextContent(/^(10:00|09:5\d)$/);
    expect(screen.queryByRole('button', { name: 'Connect device' })).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(300_000));
    expect(screen.getByRole('timer')).toHaveTextContent(/^(05:00|04:5\d)$/);

    await act(() => vi.advanceTimersByTimeAsync(300_000));
    expect(screen.getByRole('alert')).toHaveTextContent('Link expired');
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'New link' }));
    expect(await screen.findByRole('timer')).toHaveTextContent(/^(10:00|09:5\d)$/);
    expect(screen.queryByText('Link expired')).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('disconnects this device only after a confirmation', async () => {
    window.location.hash = '#/settings/remote-access';
    remoteAccess = {
      enabled: true,
      available: true,
      problem: null,
      unused_link: null,
      on_this_computer: false,
      devices: [{ ...tablet, this_device: true }],
    };
    const removals = vi.fn();
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method !== 'DELETE')
        return reply(url.startsWith('/api/remote-access') ? remoteAccess : url.startsWith('/api/runs') ? runs : settings[url]);
      removals(url);
      return new Promise(() => {});
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Disconnect this device?' })).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(removals).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Disconnect' }));
    expect(removals).toHaveBeenCalledTimes(1);
  });

  it('removes every device from the computer', async () => {
    window.location.hash = '#/settings/remote-access';
    remoteAccess = {
      enabled: true,
      available: true,
      problem: null,
      unused_link: null,
      on_this_computer: true,
      devices: [tablet, { ...tablet, id: 'phone', name: 'iPhone, Safari' }],
    };
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Remove all devices' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove all devices' }));
    expect(await screen.findByText('No device is connected.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove all devices' })).not.toBeInTheDocument();
  });

  it('lets a connected device see the devices and disconnect itself or all of them', async () => {
    remoteAccess = {
      enabled: true,
      available: true,
      problem: null,
      unused_link: null,
      on_this_computer: false,
      devices: [
        { ...tablet, this_device: true },
        { ...tablet, id: 'phone', name: 'iPhone, Safari' },
      ],
    };
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '2 connected devices' }));
    const row = (await screen.findByText('This device')).closest('li');
    expect(row).toContainElement(screen.getByRole('button', { name: 'Disconnect' }));
    expect(screen.getByRole('button', { name: 'Remove all devices' })).toBeEnabled();
    expect(screen.getByRole('switch', { name: 'Devices on your home network' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Connect device' })).not.toBeInTheDocument();
  });

  it('marks a device connected in the last day as new, until that day is over', async () => {
    window.location.hash = '#/settings/remote-access';
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const almostADayAgo = new Date(Date.now() - 86_400_000 + 60_000).toISOString();
    remoteAccess = {
      enabled: true,
      available: true,
      problem: null,
      unused_link: null,
      on_this_computer: true,
      devices: [tablet, { ...tablet, id: 'phone', name: 'iPhone, Safari', connected_at: almostADayAgo }],
    };
    render(<App />);
    expect(await screen.findByRole('button', { name: '2 connected devices, 1 new' })).toHaveTextContent('NEW');
    expect(screen.getByText('iPhone, Safari')).toHaveTextContent('NEW');
    expect(screen.getByText('iPad, Safari')).not.toHaveTextContent('NEW');

    await act(() => vi.advanceTimersByTimeAsync(70_000));

    expect(screen.getByRole('button', { name: '2 connected devices' })).not.toHaveTextContent('NEW');
    expect(screen.queryByText('NEW')).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('says why remote access does not work after a restart, until it works', async () => {
    window.location.hash = '#/settings/remote-access';
    remoteAccess = { enabled: true, available: false, problem: null, unused_link: null, on_this_computer: true, devices: [tablet] };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    expect(await screen.findByRole('switch', { name: 'Devices on your home network', checked: true })).toBeInTheDocument();
    expect(screen.getByText('Preparing the site for other devices…')).toBeInTheDocument();

    remoteAccess = { ...remoteAccess, problem: 'This computer is not connected to a network' };
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole('alert')).toHaveTextContent('cannot open Nightdokk now: This computer is not connected to a network.');
    expect(screen.queryByText('Preparing the site for other devices…')).not.toBeInTheDocument();
    expect(screen.getByText('iPad, Safari')).toBeInTheDocument();

    remoteAccess = { ...remoteAccess, available: true, problem: null };
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Preparing the site for other devices…')).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('hides the link while devices cannot open it, and for good once it no longer works', async () => {
    window.location.hash = '#/settings/remote-access';
    remoteAccess = { enabled: true, available: true, problem: null, unused_link: null, on_this_computer: true, devices: [] };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect device' }));
    expect(await screen.findByRole('textbox', { name: 'One-time link' })).toHaveValue(LINK);

    remoteAccess = { ...remoteAccess, available: false, problem: 'no network' };
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByRole('textbox', { name: 'One-time link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'QR code of the one-time link' })).not.toBeInTheDocument();

    remoteAccess = { ...remoteAccess, available: true, problem: null };
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByRole('textbox', { name: 'One-time link' })).toHaveValue(LINK);

    remoteAccess = { ...remoteAccess, unused_link: null };
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByRole('textbox', { name: 'One-time link' })).not.toBeInTheDocument();
    vi.useRealTimers();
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
