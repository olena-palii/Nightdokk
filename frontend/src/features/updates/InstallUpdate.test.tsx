import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '@/App';
import * as page from '@/api/page';
import type { Installation, RunningVersion } from '@/domain/updates';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

const idle: Installation = {
  phase: 'none',
  step: null,
  short_commit: null,
  problem: null,
  finished_at: null,
  start_again: false,
  build_image: false,
  blocked: null,
};

const behind: RunningVersion = {
  state: 'behind',
  commit: OLD,
  short_commit: OLD.slice(0, 7),
  has_local_changes: false,
  ahead: 0,
  behind: 1,
  missing: [{ commit: NEW, short_commit: NEW.slice(0, 7), title: 'feat: newer' }],
  checked_at: null,
  installation: idle,
};

let nightdokk: RunningVersion | null;
let remoteAccess: { enabled: boolean; available: boolean; problem: string | null };
let served: string;
let refusal: string | null;
let presses: number;
const reload = vi.spyOn(page, 'reloadPage').mockImplementation(() => undefined);

const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

function answer(url: string, init?: RequestInit) {
  if (nightdokk === null) return Promise.reject(new TypeError('Failed to fetch'));
  if (url === '/') return Promise.resolve(new Response(served));
  if (url.startsWith('/api/remote-access')) return reply({ ...remoteAccess, unused_link: null, on_this_computer: true, devices: [] });
  if (url === '/api/updates/installation' && init?.method === 'POST') {
    presses += 1;
    if (refusal !== null) return reply({ detail: refusal }, 503);
    nightdokk = { ...nightdokk, installation: { ...idle, phase: 'preparing', step: 'starting' } };
    return reply(nightdokk, 202);
  }
  return reply(url === '/api/updates' ? nightdokk : []);
}

const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1000));
const button = () => screen.getByRole('button', { name: 'Update and reload' });

async function open(version: RunningVersion | null) {
  nightdokk = version;
  render(<App />);
  await seconds(0);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal('fetch', answer);
  window.location.hash = '#/settings/update';
  remoteAccess = { enabled: false, available: false, problem: null };
  served = '';
  refusal = null;
  presses = 0;
  reload.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('follows an update through the restart and reloads when the new version answers', async () => {
  await open(behind);
  fireEvent.click(button());
  await seconds(0);
  expect(screen.getByText('Starting…')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Update and reload' })).not.toBeInTheDocument();

  nightdokk = { ...behind, installation: { ...idle, phase: 'switching', short_commit: 'bbbbbbb' } };
  await seconds(1);
  expect(screen.getByText(/Switching to version bbbbbbb/)).toBeInTheDocument();
  nightdokk = { ...nightdokk, installation: { ...nightdokk.installation, problem: 'Nothing newer could be installed: no network' } };
  await seconds(1);
  expect(screen.getByText('Nothing newer could be installed: no network')).toBeInTheDocument();

  nightdokk = null;
  await seconds(2);
  expect(screen.getByText(/Nightdokk is restarting/)).toBeInTheDocument();
  expect(screen.queryByText(/unavailable/)).not.toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
  await seconds(200);
  expect(screen.getByText(/has not answered for more than 3 minutes/)).toBeInTheDocument();

  nightdokk = { ...behind, state: 'checking', commit: NEW, behind: 0, missing: [], installation: { ...idle, phase: 'done' } };
  await seconds(1);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/was updated/)).not.toBeInTheDocument();
  expect(presses).toBe(1);
});

it('shows an update that another device started, and why it failed, and can try again', async () => {
  await open(behind);
  nightdokk = { ...behind, installation: { ...idle, phase: 'preparing', step: 'downloading' } };
  await seconds(10);
  expect(screen.getByText('Downloading…')).toBeInTheDocument();

  nightdokk = { ...behind, installation: { ...idle, phase: 'failed', problem: 'The backend did not become healthy' } };
  await seconds(1);

  expect(screen.getByRole('alert')).toHaveTextContent('The last update failed. Version aaaaaaa is running.');
  expect(screen.getByRole('alert')).toHaveTextContent('The backend did not become healthy');
  expect(reload).not.toHaveBeenCalled();
  fireEvent.click(button());
  await seconds(0);
  expect(presses).toBe(1);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('reloads a page that was loaded from the old version during the restart', async () => {
  const script = document.createElement('script');
  script.type = 'text/plain';
  script.setAttribute('src', '/assets/index-old.js');
  document.head.append(script);
  served = '<script type="module" src="/assets/index-old.js"></script>';
  const foreign = document.createElement('script');
  foreign.type = 'text/plain';
  foreign.setAttribute('src', 'chrome-extension://abc/assets/inject.js');
  document.head.append(foreign);
  await open(behind);
  await seconds(30);
  expect(reload).not.toHaveBeenCalled();
  foreign.remove();

  served = '<script type="module" src="/assets/index-new.js"></script>';
  await open(behind);
  expect(reload).toHaveBeenCalledTimes(1);
  script.remove();
});

it('says why an update is not possible', async () => {
  await open({ ...behind, installation: { ...idle, blocked: 'Nightdokk was not started with npm start.' } });

  expect(button()).toBeDisabled();
  expect(button()).toHaveAccessibleDescription('Nightdokk was not started with npm start.');
});

it('says why an update was not started', async () => {
  refusal = 'database or disk is full';
  await open(behind);

  fireEvent.click(button());
  await seconds(0);

  expect(screen.getByRole('alert')).toHaveTextContent('The update was not started.database or disk is full');
  expect(button()).toBeEnabled();
});

it('shows what is stuck and offers no other update', async () => {
  const problem = 'Free some space, then run npm start.';
  await open({ ...behind, installation: { ...idle, phase: 'stuck', problem, blocked: 'The last update has not ended.' } });

  expect(screen.getByRole('alert')).toHaveTextContent(problem);
  expect(button()).toBeDisabled();
});

it('shows what is left to do on the computer after an update', async () => {
  const done: Installation = { ...idle, phase: 'done', short_commit: 'aaaaaaa', start_again: true, build_image: true };
  await open({ ...behind, state: 'up_to_date', behind: 0, missing: [], installation: done });

  expect(screen.getByRole('region', { name: 'Update' })).toHaveTextContent('Nightdokk was updated to version aaaaaaa.');
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    expect.stringContaining('npm run image:build'),
    expect.stringContaining('npm start'),
  ]);
  expect(screen.queryByRole('button', { name: 'Update and reload' })).not.toBeInTheDocument();
});

it('warns before an update when devices could not come back', async () => {
  remoteAccess = { enabled: true, available: true, problem: null };
  await open(behind);
  expect(screen.queryByText(/may not come back/)).not.toBeInTheDocument();

  remoteAccess = { enabled: true, available: false, problem: 'no home network' };
  await seconds(5);

  expect(screen.getByText(/no home network. After the update a tablet or phone may not come back/)).toBeInTheDocument();
});

it('offers nothing to a version that has every commit', async () => {
  await open({ ...behind, state: 'up_to_date', behind: 0, missing: [] });

  expect(await screen.findByText('Up to date')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Update' })).not.toBeInTheDocument();
});
