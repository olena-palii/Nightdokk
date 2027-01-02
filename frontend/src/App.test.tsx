import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAppearance } from '@/features/appearance/appearance';
import { chooseDesign, startDesign } from '@/features/appearance/design';
import { App } from './App';

let settings: Record<string, unknown>;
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
  brings: [],
  keeps_running: false,
  checked_at: '2026-01-01T10:00:00Z',
};

const notStarted = {
  phase: 'none',
  step: null,
  short_commit: null,
  problem: null,
  blocked: null,
  running_commit: currentVersion.commit,
  start_again: false,
  run: null,
  image_command: null,
  last_update: null,
  never_updated: true,
};

const behindByOne = {
  ...currentVersion,
  state: 'behind',
  behind: 1,
  brings: ['page'],
  missing: [{ commit: 'c41e7a95d20b', short_commit: 'c41e7a9', title: 'fix: repair the list' }],
};

function reply(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function answerChecks(check: () => Promise<Response>) {
  const answering = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url === '/api/updates/check' ? check() : answering(url, init)));
}

function checkFinds(version: object) {
  answerChecks(() => {
    settings['/api/updates'] = version;
    return reply(version);
  });
}

async function openSettings() {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  await screen.findByRole('heading', { name: 'Settings' });
}

describe('the product Settings page', () => {
  beforeEach(() => {
    settings = {
      '/api/settings/backup': { auto_backup: false, failure: null },
      '/api/settings/theme': { default_theme: null },
      '/api/updates': currentVersion,
      '/api/updates/installation': notStarted,
      '/api/runs?kind=workflow&limit=500': [],
    };
    remoteAccess = { enabled: false, available: false, problem: null, unused_link: null, on_this_computer: true, devices: [] };
    window.localStorage.clear();
    window.location.hash = '';
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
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

  it('shows on the Settings page that the last backup failed', async () => {
    settings['/api/settings/backup'] = { auto_backup: true, failure: 'The copy did not pass the check' };
    await openSettings();

    expect(await screen.findByRole('alert')).toHaveTextContent('The last backup failed: The copy did not pass the check');
  });

  it('shows a backup that fails while the Settings page is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openSettings();
    await screen.findByRole('switch', { name: 'Daily backups' });
    settings['/api/settings/backup'] = { auto_backup: true, failure: 'No space left' };

    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(await screen.findByRole('alert')).toHaveTextContent('The last backup failed: No space left');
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

    expect(await screen.findByRole('region', { name: 'What this update brings' })).toHaveTextContent('Repair the list');
    expect(screen.getByText('The newest 1 of 120 commits.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  it('checks for a new version at once and shows what it found', async () => {
    window.location.hash = '#/settings/update';
    checkFinds(currentVersion);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check now' }));
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    expect(await screen.findByRole('button', { name: 'Check now' })).toBeEnabled();
    expect(screen.getByText('Up to date')).toBeInTheDocument();

    const missing = [{ commit: 'c41e7a95d20b', short_commit: 'c41e7a9', title: 'fix: repair the list' }];
    checkFinds({ ...currentVersion, state: 'behind', behind: 1, missing });
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));

    expect(await screen.findByText('1 commit behind main')).toBeInTheDocument();
    expect(screen.queryByText('Up to date')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'What this update brings' })).toHaveTextContent('Repair the list');
  });

  it('says why the last check failed until the next press, also while Nightdokk does not answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/update';
    answerChecks(() => reply({ detail: 'It is stopping' }, 503));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Your last check failed: It is stopping')).toHaveAttribute('role', 'alert');

    const answering = globalThis.fetch;
    vi.stubGlobal('fetch', () => Promise.reject(new Error('No connection')));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText('The version is unavailable: No connection')).toBeInTheDocument();
    expect(screen.getByText('Your last check failed: It is stopping')).toBeInTheDocument();

    vi.stubGlobal('fetch', answering);
    checkFinds(currentVersion);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText('Your last check failed: It is stopping')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Check now' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says that it is checking until the new status is shown, and keeps a newer one from a poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/update';
    let answer = () => {};
    answerChecks(() => new Promise((resolve) => (answer = () => void reply(currentVersion).then(resolve))));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check now' }));
    settings['/api/updates'] = { ...currentVersion, state: 'behind', behind: 1 };
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText('1 commit behind main')).toBeInTheDocument();
    const answering = globalThis.fetch;
    let show = () => {};
    const read = vi.fn(
      () =>
        new Promise((resolve) => {
          show = () => void reply({ ...currentVersion, state: 'behind', behind: 2 }).then(resolve);
        }),
    );
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url === '/api/updates' ? read() : answering(url, init)));

    answer();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(read).toHaveBeenCalledOnce();
    expect(screen.getByText('1 commit behind main')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();

    show();
    expect(await screen.findByRole('button', { name: 'Check now' })).toBeEnabled();
    expect(screen.getByText('2 commits behind main')).toBeInTheDocument();
  });

  it('stops saying the version is up to date when Nightdokk does not answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/update';
    render(<App />);
    expect(await screen.findByText('Up to date')).toBeInTheDocument();

    vi.stubGlobal('fetch', () => reply({ detail: 'It is stopping' }, 503));
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(screen.getByText('The version is unavailable: It is stopping')).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('Up to date')).not.toBeInTheDocument();
  });

  it('keeps the page as it is and says so when a request gets no answer', async () => {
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

    expect(screen.getByRole('note', { name: 'Connection' })).toHaveTextContent('Nightdokk is restarting or stopped.');
    expect(screen.getByText('Up to date')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so when only the version is not answered, while Nightdokk itself answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/update';
    render(<App />);
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
    const answering = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url === '/api/updates' ? Promise.reject(new TypeError('Load failed')) : answering(url, init),
    );
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText('The version is unavailable: The answer took too long or was cut off')).toBeInTheDocument();
    expect(screen.queryByText('Up to date')).not.toBeInTheDocument();
    expect(screen.queryByRole('note', { name: 'Connection' })).not.toBeInTheDocument();
  });

  it('shows what to do at the computer also when the version was never answered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/update';
    settings['/api/updates/installation'] = { ...notStarted, phase: 'done', start_again: true };
    const answering = globalThis.fetch;
    let isDown = false;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      isDown || url === '/api/updates' ? Promise.reject(new TypeError('Load failed')) : answering(url, init),
    );
    render(<App />);
    expect(await screen.findByText(/Stop Nightdokk and run npm start/)).toBeInTheDocument();
    isDown = true;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(screen.getByRole('note', { name: 'Connection' })).toBeInTheDocument();
    expect(screen.getByText(/Stop Nightdokk and run npm start/)).toBeInTheDocument();
  });

  it('reads the default theme again once Nightdokk answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/settings/general';
    const answering = globalThis.fetch;
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')));
    render(<App />);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.queryByText(/The default theme is unavailable/)).not.toBeInTheDocument();
    vi.stubGlobal('fetch', answering);
    const read = vi.fn(answering);
    vi.stubGlobal('fetch', read);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(read.mock.calls.map(([url]) => url)).toContain('/api/settings/theme');
    expect(screen.queryByText(/The default theme is unavailable/)).not.toBeInTheDocument();
  });

  describe('the button that updates Nightdokk', () => {
    const reload = vi.fn();
    const answers = (installation: object) => {
      settings['/api/updates/installation'] = { ...notStarted, ...installation };
      return act(() => vi.advanceTimersByTimeAsync(2_000));
    };

    beforeEach(async () => {
      reload.mockClear();
      const real = window.location;
      const location = new Proxy({} as Location, {
        get: (_, name) => (name === 'reload' ? reload : (Reflect.get(real, name) as unknown)),
        set: (_, name, value) => Reflect.set(real, name, value),
      });
      vi.stubGlobal('location', location);
      vi.useFakeTimers({ shouldAdvanceTime: true });
      window.location.hash = '#/settings/update';
      settings['/api/updates'] = behindByOne;
      render(<App />);
      await screen.findByText('Not updated yet');
    });

    const press = () => act(async () => Promise.resolve(fireEvent.click(screen.getByRole('button', { name: 'Update and reload' }))));

    it('shows the steps, waits through the restart and reloads for the new version', async () => {
      settings['/api/updates/installation'] = { ...notStarted, phase: 'preparing', step: 'downloading' };
      await press();
      expect(await screen.findByText('Downloading')).toHaveAttribute('role', 'status');
      expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Check now' })).not.toBeInTheDocument();
      await answers({ phase: 'switching', short_commit: 'c41e7a9' });
      expect(screen.getByText(/Switching to version c41e7a9/)).toHaveAttribute('role', 'status');

      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
      await act(() => vi.advanceTimersByTimeAsync(12_000));
      expect(screen.getByText('Nightdokk is restarting')).toHaveAttribute('role', 'status');
      expect(screen.getByRole('region', { name: 'What this update brings' })).toHaveTextContent('Repair the list');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      const note = screen.getByRole('note', { name: 'Connection' });
      expect(note).toHaveTextContent('Nightdokk is restarting. You do not have to refresh.');
      await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
      expect(note).toHaveTextContent('has not answered for more than 2 minutes');

      vi.stubGlobal('fetch', answering);
      await answers({ phase: 'switching', running_commit: 'c41e7a95d20b' });
      expect(reload).not.toHaveBeenCalled();
      await answers({ phase: 'done', short_commit: 'c41e7a9', running_commit: 'c41e7a95d20b' });
      expect(reload).toHaveBeenCalled();
    });

    it('stays the same between the answer to a press and the first step', async () => {
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? reply(notStarted, 202)
          : url.endsWith('/installation')
            ? new Promise(() => undefined)
            : answering(url, init),
      );
      await press();
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
      expect(screen.getByText('Starting')).toHaveAttribute('role', 'status');
      expect(screen.getByText('Not updated yet')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Check now' })).not.toBeInTheDocument();

      vi.stubGlobal('fetch', answering);
      await answers({ phase: 'failed', problem: 'no network' });
      await act(() => vi.advanceTimersByTimeAsync(8_000));
      expect(screen.getByRole('button', { name: 'Update and reload' })).toBeEnabled();
    });

    it('does not ask to stop Nightdokk once an update was asked for', async () => {
      await answers({ phase: 'done', start_again: true, image_command: 'npm run image:build' });
      expect(screen.getAllByText(/^At the computer:/)).toHaveLength(2);
      const answering = globalThis.fetch;
      let accept = () => {};
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? new Promise((resolve) => (accept = () => void reply(notStarted, 202).then(resolve)))
          : answering(url, init),
      );
      await press();
      expect(screen.getByText('Starting')).toBeInTheDocument();
      expect(screen.queryByText(/^At the computer:/)).not.toBeInTheDocument();

      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
      await act(async () => {
        accept();
        await vi.advanceTimersByTimeAsync(4_000);
      });
      expect(screen.getByText('Nightdokk is restarting')).toBeInTheDocument();
      expect(screen.queryByText(/^At the computer:/)).not.toBeInTheDocument();
    });

    it('ignores a late answer to an earlier press', async () => {
      const answering = globalThis.fetch;
      const lose: ((reason: Error) => void)[] = [];
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? new Promise((_, reject) => lose.push(reject)) : answering(url, init),
      );
      await press();
      await answers({ phase: 'failed', problem: 'no network', run: 'one' });
      await press();
      expect(lose).toHaveLength(2);
      const late = async (index: number) =>
        act(async () => {
          lose[index]?.(new TypeError('Failed to fetch'));
          await vi.advanceTimersByTimeAsync(100);
        });

      await late(0);
      expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
      expect(screen.queryByText(/^It is not known whether the update started/)).not.toBeInTheDocument();
      await late(1);
      expect(screen.getByText(/^It is not known whether the update started/)).toBeInTheDocument();
    });

    it('keeps the version and its commits when only the version stops answering after a press', async () => {
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') return new Promise(() => undefined);
        return url === '/api/updates' ? Promise.reject(new TypeError('Failed to fetch')) : answering(url, init);
      });
      await press();
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
      expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('5d37bf2');
      expect(screen.getByRole('region', { name: 'What this update brings' })).toHaveTextContent('Repair the list');
      expect(screen.queryByText(/^The version is unavailable/)).not.toBeInTheDocument();
    });

    it('changes the version and its history together', async () => {
      const last_update = { finished_at: new Date(Date.now() - 60 * 60_000).toISOString(), count: 0, commits: [] };
      await answers({ phase: 'switching', last_update });
      const version = screen.getByRole('region', { name: 'Version' });
      expect(version).toHaveTextContent('5d37bf2Updated an hour ago');

      settings['/api/updates'] = { ...currentVersion, commit: 'c41e7a95d20b', short_commit: 'c41e7a9' };
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(version).toHaveTextContent('5d37bf2Updated an hour ago');
      expect(screen.getByText('1 commit behind main')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'What this update brings' })).toHaveTextContent('Repair the list');
      expect(screen.queryByText('Up to date')).not.toBeInTheDocument();

      settings['/api/updates'] = behindByOne;
      await answers({ phase: 'switching', running_commit: 'c41e7a95d20b', last_update: { ...last_update, finished_at: null } });
      expect(version).toHaveTextContent('5d37bf2Updated an hour ago');
      expect(screen.getByText('1 commit behind main')).toBeInTheDocument();
      expect(reload).not.toHaveBeenCalled();
    });

    it('keeps the history after you leave the section right after a press and come back', async () => {
      let accept = () => {};
      vi.stubGlobal('fetch', (_: string, init?: RequestInit) => {
        if (init?.method === 'POST') return new Promise((resolve) => (accept = () => void reply(notStarted, 202).then(resolve)));
        return Promise.reject(new TypeError('Failed to fetch'));
      });
      await press();
      await act(async () => {
        accept();
        await vi.advanceTimersByTimeAsync(100);
      });
      act(() => {
        window.location.hash = '#/settings/general';
      });
      await screen.findByRole('switch', { name: 'Daily backups' });
      act(() => {
        window.location.hash = '#/settings/update';
      });
      expect(await screen.findByText('Nightdokk is restarting')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('5d37bf2Not updated yet');
    });

    it('keeps the history of the version when a poll fails before the press is answered', async () => {
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') return new Promise(() => undefined);
        return url.endsWith('/installation') ? Promise.reject(new TypeError('Failed to fetch')) : answering(url, init);
      });
      await press();
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled();
      expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('Not updated yet');
    });

    it('shows the version again after its commit could not be read', async () => {
      cleanup();
      settings['/api/updates'] = { ...currentVersion, state: 'unknown_version', commit: null, short_commit: null, checked_at: null };
      settings['/api/updates/installation'] = { ...notStarted, running_commit: null, blocked: 'No commit' };
      render(<App />);
      expect(await screen.findByText('Unknown version')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Check now' })).not.toBeInTheDocument();

      settings['/api/updates'] = behindByOne;
      await answers({});
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('5d37bf2');
      expect(screen.getByRole('button', { name: 'Check now' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Update and reload' })).toBeEnabled();

      settings['/api/updates'] = { ...currentVersion, state: 'unknown_version', commit: null, short_commit: null };
      await answers({ running_commit: null, blocked: 'No commit' });
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('Unknown');
      expect(screen.getByText('Unknown version')).toBeInTheDocument();
    });

    it('hides the last failure once you try again, and shows a new one at once', async () => {
      await answers({ phase: 'failed', problem: 'no network', run: 'one' });
      expect(screen.getByRole('alert')).toHaveTextContent('no network');
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? new Promise(() => undefined) : answering(url, init),
      );
      await press();
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(screen.getByText('Starting')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await answers({ phase: 'failed', problem: 'disk is full', run: 'two' });
      expect(screen.getByRole('alert')).toHaveTextContent('disk is full');
    });

    it('stays on the page after a failed update and can try again', async () => {
      await answers({ phase: 'failed', problem: 'no network' });
      expect(screen.getByRole('alert')).toHaveTextContent('The last update failed: no network. The previous version keeps running.');
      expect(reload).not.toHaveBeenCalled();

      settings['/api/updates/installation'] = { ...notStarted, phase: 'preparing', step: 'starting' };
      await press();
      expect(await screen.findByText('Starting')).toHaveAttribute('role', 'status');
    });

    it('asks for a new npm start while a part of the new version needs it', async () => {
      await answers({ phase: 'done', short_commit: 'b52a1f8', start_again: true });
      expect(within(screen.getByRole('region', { name: 'Version' })).getByText(/Stop Nightdokk and run npm start/)).toBeInTheDocument();
      await answers({ phase: 'done', short_commit: 'b52a1f8' });
      expect(screen.queryByText(/npm start/)).not.toBeInTheDocument();
    });

    it('asks for a new session image until the image fits the version', async () => {
      await answers({ phase: 'done', short_commit: 'b52a1f8', image_command: 'npm run image:build' });
      expect(screen.getByText(/At the computer: Run npm run image:build/)).toBeInTheDocument();
      await answers({ phase: 'preparing', step: 'downloading', image_command: 'npm run image:build' });
      expect(screen.queryByText(/image:build/)).not.toBeInTheDocument();
      await answers({ phase: 'done', short_commit: 'b52a1f8' });
      expect(screen.queryByText(/image:build/)).not.toBeInTheDocument();
    });

    it('keeps the instructions for the computer when only the version cannot be read', async () => {
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        url === '/api/updates' ? reply({ detail: 'no git' }, 503) : answering(url, init),
      );
      settings['/api/updates/installation'] = { ...notStarted, image_command: 'npm run image:build' };
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.getByText('The version is unavailable: no git')).toBeInTheDocument();
      const version = within(screen.getByRole('region', { name: 'Version' }));
      expect(version.getByText('5d37bf2')).toBeInTheDocument();
      expect(version.getByText(/Run npm run image:build/)).toBeInTheDocument();
    });

    it('is shown only when there is something new', async () => {
      expect(screen.getByRole('button', { name: 'Update and reload' })).toBeEnabled();
      settings['/api/updates'] = currentVersion;
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.getByText('Up to date')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Update and reload' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Check now' })).toBeEnabled();
    });

    it('lists the commits of the last update apart from those of the next one', async () => {
      const commits = [{ commit: '5d37bf2a6c9e', short_commit: '5d37bf2', title: 'feat: add a filter' }];
      const last = (minutesAgo: number) => ({
        finished_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
        count: 1,
        commits,
      });
      await answers({ phase: 'done', last_update: last(0) });
      const version = within(screen.getByRole('region', { name: 'Version' }));
      expect(version.getByText('Updated just now')).toBeInTheDocument();
      expect(version.getByText('This commit was installed.')).toBeInTheDocument();
      expect(version.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Add a filter']);
      expect(screen.getByRole('region', { name: 'What this update brings' })).not.toHaveTextContent('Add a filter');

      await answers({ phase: 'failed', problem: 'no network', last_update: last(2 * 24 * 60) });
      expect(version.getByText('Updated 2 days ago')).toBeInTheDocument();
      expect(version.getByText('Add a filter')).toBeInTheDocument();
    });

    it('says before the update what must be done at the computer', async () => {
      const show = (brings: string[], keepsRunning = false) => {
        const missing = [{ commit: 'c41e7a95d20b', short_commit: 'c41e7a9', title: 'fix: repair the list' }];
        settings['/api/updates'] = { ...currentVersion, state: 'behind', behind: 1, brings, keeps_running: keepsRunning, missing };
        return act(() => vi.advanceTimersByTimeAsync(10_000));
      };

      await show(['page', 'start_scripts']);
      const contents = screen.getByRole('region', { name: 'What this update brings' });
      expect(contents).toHaveTextContent('The interface and the start scripts change. Nightdokk restarts by itself.');
      expect(contents).toHaveTextContent('After the update, stop Nightdokk at the computer and run npm start.');

      await show(['page']);
      expect(contents).toHaveTextContent('Only the interface changes. Nightdokk restarts by itself.');
      expect(contents).not.toHaveTextContent('at the computer');

      await show(['page'], true);
      expect(contents).toHaveTextContent('Only the interface changes. Nightdokk does not restart.');

      await show(['page', 'start_scripts']);
      expect(contents).toHaveTextContent('at the computer');
      await answers({ blocked: 'An update is not finished.' });
      expect(contents).toHaveTextContent(/^What this update bringsUpdate and reloadAn update is not finished.Repair the list$/);
    });

    it('lists the five newest commits of the update, and all of them after a press', async () => {
      const missing = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((name) => ({
        commit: name,
        short_commit: name,
        title: `feat(ui)!: add ${name} (#1)`,
      }));
      settings['/api/updates'] = { ...currentVersion, state: 'behind', behind: 120, brings: ['page'], missing };
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      const contents = within(screen.getByRole('region', { name: 'What this update brings' }));
      const shown = () => contents.getAllByRole('listitem').map((item) => item.textContent);
      const first = ['Add one (#1)', 'Add two (#1)', 'Add three (#1)', 'Add four (#1)', 'Add five (#1)'];
      expect(shown()).toEqual(first);
      expect(contents.queryByText(/The newest/)).not.toBeInTheDocument();

      fireEvent.click(contents.getByRole('button', { name: 'Show more (2)' }));
      expect(contents.getByText('The newest 7 of 120 commits.')).toBeInTheDocument();
      expect(shown()).toEqual([...first, 'Add six (#1)', 'Add seven (#1)']);

      fireEvent.click(contents.getByRole('button', { name: 'Show less' }));
      expect(shown()).toEqual(first);
    });

    it('says why an update cannot start and why a press was refused', async () => {
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? reply({ detail: 'disk is full' }, 409) : answering(url, init),
      );
      await press();
      expect(await screen.findByRole('alert')).toHaveTextContent('The update was not started: disk is full');

      await answers({ blocked: 'Nightdokk is comparing this version with main.' });
      expect(screen.getByText('Nightdokk is comparing this version with main.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Update and reload' })).toBeDisabled();
    });

    it('does not say that an update failed to start when only its answer was lost', async () => {
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? Promise.reject(new TypeError('Failed to fetch')) : answering(url, init),
      );
      await press();
      expect(await screen.findByRole('alert')).toHaveTextContent('It is not known whether the update started: Nightdokk does not answer');

      await answers({ phase: 'preparing', step: 'downloading' });
      expect(screen.getByText('Downloading')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await answers({ phase: 'failed', problem: 'no network' });
      expect(screen.getByRole('alert')).toHaveTextContent('The last update failed: no network. The previous version keeps running.');
    });

    it('says that a start is not known only until another run of the update is read', async () => {
      const failed = { phase: 'failed', problem: 'no network' };
      await answers({ ...failed, run: 'one' });
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? Promise.reject(new TypeError('Failed to fetch')) : answering(url, init),
      );
      await press();
      await answers({ ...failed, run: 'one' });
      expect(screen.getByText(/^It is not known whether the update started/)).toBeInTheDocument();

      await answers({ ...failed, run: 'two' });
      expect(screen.queryByText(/^It is not known whether the update started/)).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('no network');
    });

    it('keeps the failure that it read before a late answer to the press', async () => {
      const answering = globalThis.fetch;
      let losePress: (reason: Error) => void = () => undefined;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? new Promise((_, reject) => (losePress = reject)) : answering(url, init),
      );
      await press();
      await answers({ phase: 'failed', problem: 'no network', run: 'one' });
      expect(screen.queryByRole('button', { name: 'Updating…' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Update and reload' })).toBeEnabled();
      vi.stubGlobal('fetch', () => new Promise(() => undefined));
      await act(async () => {
        losePress(new TypeError('Failed to fetch'));
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(screen.getByRole('alert')).toHaveTextContent('The last update failed: no network. The previous version keeps running.');
    });

    it('still says that a start is not known after you left the section and came back', async () => {
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? Promise.reject(new TypeError('Failed to fetch')) : answering(url, init),
      );
      await press();
      act(() => {
        window.location.hash = '#/settings/general';
      });
      await screen.findByRole('switch', { name: 'Daily backups' });
      act(() => {
        window.location.hash = '#/settings/update';
      });
      expect(await screen.findByText(/^It is not known whether the update started/)).toBeInTheDocument();
      await answers({ phase: 'failed', problem: 'no network', run: 'one' });
      expect(screen.queryByText(/^It is not known whether the update started/)).not.toBeInTheDocument();
    });

    it('asks nothing while another section is open', async () => {
      act(() => {
        window.location.hash = '#/settings/general';
      });
      await screen.findByRole('switch', { name: 'Daily backups' });
      const answering = globalThis.fetch;
      const asked = vi.fn();
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
        asked(url);
        return answering(url, init);
      });
      await act(() => vi.advanceTimersByTimeAsync(12_000));
      expect(asked).toHaveBeenCalledWith('/api/updates');
      expect(asked).not.toHaveBeenCalledWith('/api/updates/installation');
    });

    it('waits for a new answer after you come back to the section', async () => {
      act(() => {
        window.location.hash = '#/settings/general';
      });
      await screen.findByRole('switch', { name: 'Daily backups' });
      vi.stubGlobal('fetch', () => new Promise(() => undefined));
      act(() => {
        window.location.hash = '#/settings/update';
      });
      expect(await screen.findByRole('button', { name: 'Update and reload' })).toBeDisabled();
    });

    it('ignores the answer to a press that comes after you left the section', async () => {
      const answering = globalThis.fetch;
      let answerPress: (response: Response) => void = () => undefined;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        init?.method === 'POST' ? new Promise<Response>((resolve) => (answerPress = resolve)) : answering(url, init),
      );
      await press();
      act(() => {
        window.location.hash = '#/settings/general';
      });
      await screen.findByRole('switch', { name: 'Daily backups' });
      vi.stubGlobal('fetch', () => new Promise(() => undefined));
      await act(async () => {
        answerPress(await reply({ ...notStarted, phase: 'failed', problem: 'no network' }, 202));
        await vi.advanceTimersByTimeAsync(100);
      });
      act(() => {
        window.location.hash = '#/settings/update';
      });
      expect(await screen.findByRole('button', { name: 'Updating…' })).toBeDisabled();
      expect(screen.queryByText(/no network/)).not.toBeInTheDocument();
    });

    it('keeps asking for a new npm start while Nightdokk is stopped, until it was done', async () => {
      await answers({ phase: 'done', short_commit: 'b52a1f8', start_again: true });
      const hint = /Stop Nightdokk and run npm start/;
      expect(screen.getByText(hint)).toBeInTheDocument();
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')));
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(screen.getByText(hint)).toBeInTheDocument();
      expect(screen.queryByText(/unavailable|Load failed/)).not.toBeInTheDocument();

      vi.stubGlobal('fetch', answering);
      await answers({ phase: 'done', short_commit: 'b52a1f8' });
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(screen.queryByText(hint)).not.toBeInTheDocument();
      expect(screen.queryByRole('note', { name: 'Connection' })).not.toBeInTheDocument();
      expect(reload).not.toHaveBeenCalled();
    });

    it('does not call a later silence a restart when the update failed while another page was open', async () => {
      await answers({ phase: 'preparing', step: 'downloading' });
      act(() => {
        window.location.hash = '#/sessions';
      });
      await answers({ phase: 'failed', problem: 'The disk is full' });
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')));
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.getByRole('note', { name: 'Connection' })).toHaveTextContent('Nightdokk is restarting or stopped.');
    });

    it('waits on another page until the switch has ended before it reloads', async () => {
      act(() => {
        window.location.hash = '#/sessions';
      });
      settings['/api/updates'] = { ...currentVersion, commit: 'c41e7a95d20b' };
      await answers({ phase: 'switching', running_commit: 'c41e7a95d20b' });
      await act(() => vi.advanceTimersByTimeAsync(12_000));
      expect(reload).not.toHaveBeenCalled();
      await answers({ phase: 'done', running_commit: 'c41e7a95d20b' });
      expect(reload).toHaveBeenCalled();
    });

    it('asks every 2 seconds on another page also while the state of the update is refused', async () => {
      await answers({ phase: 'preparing', step: 'downloading' });
      act(() => {
        window.location.hash = '#/sessions';
      });
      const answering = globalThis.fetch;
      const read = vi.fn(() => reply({ detail: 'It is busy' }, 503));
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.endsWith('/installation') ? read() : answering(url, init)));
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(read.mock.calls.length).toBeGreaterThanOrEqual(4);
      expect(read.mock.calls.length).toBeLessThanOrEqual(6);
    });

    it('keeps the reason of a failed update on the page while Nightdokk does not answer', async () => {
      await answers({ phase: 'failed', problem: 'The disk is full', blocked: 'Free some space first' });
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')));
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      expect(screen.getByText(/The last update failed: The disk is full/)).toBeInTheDocument();
      expect(screen.getByText('Free some space first')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Update and reload' })).toBeDisabled();
    });

    it('reloads on any page once another version answers after a restart', async () => {
      act(() => {
        window.location.hash = '#/sessions';
      });
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')));
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      expect(screen.getByRole('note', { name: 'Connection' })).toHaveTextContent('Nightdokk is restarting or stopped.');
      expect(reload).not.toHaveBeenCalled();
      settings['/api/updates'] = { ...currentVersion, commit: 'c41e7a95d20b' };
      settings['/api/updates/installation'] = { ...notStarted, phase: 'done', running_commit: 'c41e7a95d20b' };
      vi.stubGlobal('fetch', answering);
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(reload).toHaveBeenCalled();
    });

    it('reloads also when only the state of the update told the first version', async () => {
      cleanup();
      const answering = globalThis.fetch;
      vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
        url === '/api/updates' ? reply({ detail: 'no git' }, 503) : answering(url, init),
      );
      render(<App />);
      await screen.findByText(/^The version is unavailable/);
      await answers({});
      vi.stubGlobal('fetch', answering);
      settings['/api/updates'] = { ...currentVersion, commit: 'c41e7a95d20b' };
      await answers({ phase: 'switching' });
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(reload).not.toHaveBeenCalled();
      await answers({ phase: 'done', short_commit: 'c41e7a9', running_commit: 'c41e7a95d20b' });
      expect(reload).toHaveBeenCalled();
    });
  });

  it.each([
    ['#/sessions', 'Loading…'],
    ['#/sessions/active/one/chat', 'Loading…'],
    ['#/runs/requests', 'Loading…'],
    ['#/run/one/chat', 'Loading…'],
  ])('says on %s only that Nightdokk does not answer, and fills the page by itself', async (address, loading) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal(
      'EventSource',
      class extends EventTarget {
        close() {}
      },
    );
    const answering = globalThis.fetch;
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')));
    window.location.hash = address;
    render(<App />);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getAllByText(loading)).not.toHaveLength(0);
    expect(screen.getAllByRole('note', { name: 'Connection' })).toHaveLength(1);
    expect(screen.queryByText(/could not be loaded|Load failed|unavailable/)).not.toBeInTheDocument();

    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url.startsWith('/api/runs/') || url.startsWith('/api/sessions/')
        ? reply({ detail: 'not found' }, 404)
        : url.startsWith('/api/runs') || url === '/api/sessions'
          ? reply([])
          : answering(url, init),
    );
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.queryByRole('note', { name: 'Connection' })).not.toBeInTheDocument();
    expect(screen.queryByText(loading)).not.toBeInTheDocument();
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
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') return reply(settings[url]);
      settings[url] = { auto_backup: false, failure: 'The backup folder could not be written: disk full' };
      return reply({ detail: 'The backup folder could not be written: disk full' }, 503);
    });
    fireEvent.click(toggle);
    expect(await screen.findByText(/The last backup failed/)).toHaveTextContent('disk full');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(toggle).not.toBeChecked();
  });

  it('does not bring back an old refusal after the backups were switched on elsewhere', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openSettings();
    const toggle = await screen.findByRole('switch', { name: 'Daily backups', checked: false });
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') return reply(settings[url]);
      settings[url] = { auto_backup: false, failure: 'disk full' };
      return reply({ detail: 'disk full' }, 503);
    });
    fireEvent.click(toggle);
    await screen.findByText(/The last backup failed/);

    settings['/api/settings/backup'] = { auto_backup: true, failure: null };
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(toggle).toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps saying that the change was not saved when the backup state cannot be read again', async () => {
    await openSettings();
    const toggle = await screen.findByRole('switch', { name: 'Daily backups', checked: false });
    vi.stubGlobal('fetch', () => reply({ detail: 'The backup folder could not be written: disk full' }, 503));
    fireEvent.click(toggle);
    expect(await screen.findByText(/The change was not saved/)).toHaveTextContent('disk full');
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
      if (init?.method !== 'DELETE') return reply(url.startsWith('/api/remote-access') ? remoteAccess : settings[url]);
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

  it('leads back to Runs from Settings', async () => {
    render(<App />);
    expect(await screen.findByText('No runs are working right now.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect(screen.getByText('No runs are working right now.')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Runs' }));
    expect(window.location.hash).toBe('#/runs/requests');
    expect(await screen.findByRole('heading', { name: 'Runs' })).toBeVisible();
  });

  it('lists each page once in the menu', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    for (const name of ['Pages', 'Main']) {
      const items = within(screen.getByRole('navigation', { name })).getAllByRole('button');
      expect(items.map((item) => item.textContent)).toEqual(['Runs', 'Sessions']);
    }
  });

  it('leads to the prototype only from the Map', () => {
    const toPrototype = () => [...document.querySelectorAll('a')].filter((link) => link.href.includes('prototype'));
    render(<App />);
    expect(toPrototype()).toEqual([]);
    expect(screen.queryByText(/prototype/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Workspace map' }));
    expect(toPrototype()).toEqual([screen.getByRole('link', { name: 'Open prototype' })]);
    expect(screen.getByRole('link', { name: 'Open prototype' })).toHaveAttribute('href', '/prototype.html');
  });

  it.each([
    ['#/agents', '#/runs'],
    ['#/agents/done', '#/runs/done'],
    ['#/agents/ready/run-1/overview', '#/runs/ready/run-1/overview'],
  ])('leads the old address %s to %s, on load and later', (old, now) => {
    window.location.hash = old;
    render(<App />);
    expect(window.location.hash).toBe(now);
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument();
    act(() => {
      window.location.hash = '#/settings';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    act(() => {
      window.location.hash = old;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(window.location.hash).toBe(now);
  });

  it('leads an old link to the Inbox to the start page', () => {
    window.location.hash = '#/inbox';
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Runs' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument();
  });

  it('says an unknown address has no page instead of showing Runs', () => {
    window.location.hash = '#/nowhere';
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
