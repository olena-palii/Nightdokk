import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const MINUTE = 60_000;
const from = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString();

let nodes: unknown[];
let limits: unknown[];
let down: string | null;
let signIns: unknown[];
let tried: string[];

const node = (status: string, beatAgo = 0) => ({ transport: { kind: 'local' }, status, last_heartbeat_at: from(-beatAgo) });
const reached = (provider: string, resetsIn: number) => ({
  provider,
  window_kind: '5h',
  remaining_pct: 0,
  resets_at: from(resetsIn),
  source: 'rate_limit_signal',
  updated_at: from(0),
});
const left = (window_kind: '5h' | '7d', remaining_pct: number | null, resetsIn: number | null, askedAgo = 0) => ({
  provider: 'claude',
  window_kind,
  remaining_pct,
  resets_at: resetsIn === null ? null : from(resetsIn),
  source: 'provider_telemetry',
  updated_at: from(-askedAgo),
});
const meters = (name: string) =>
  within(provider(name))
    .queryAllByRole('meter')
    .map((meter) => `${meter.textContent}, ${meter.getAttribute('aria-label') ?? ''}`);

let browserAhead: number;

const reply = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { headers: { date: new Date(Date.now() - browserAhead).toUTCString() } }));

const footer = () => screen.getByRole('group', { name: 'Provider limits' });
const provider = (name: string) => within(footer()).getByRole('group', { name: `${name} limits` });
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));

async function open() {
  render(<App />);
  await seconds(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
  nodes = [node('online')];
  limits = [];
  signIns = [];
  tried = [];
  down = null;
  browserAhead = 0;
  window.location.hash = '#/agents';
  vi.stubGlobal('fetch', (url: string) => {
    if (url === down) return Promise.reject(new TypeError('Failed to fetch'));
    if (url === '/api/nodes') return reply(nodes);
    if (url === '/api/limits') return reply(limits);
    if (url === '/api/sign-ins') return reply(signIns);
    if (url.endsWith('/try-again')) {
      tried.push(url);
      signIns = [{ provider: 'claude', works: false, may_try: true }];
      return reply(signIns[0]);
    }
    return new Promise<Response>(() => undefined);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the limits and the node in the product footer', () => {
  it('says "unknown" for a provider that has refused nothing, and shows the node as online', async () => {
    await open();

    for (const name of ['claude', 'codex', 'antigravity']) expect(provider(name)).toHaveTextContent('unknown');
    expect(footer()).toHaveTextContent('Online');
  });

  it('says that a limit was reached until its reset time, and only for that provider', async () => {
    limits = [reached('codex', 90 * MINUTE), reached('claude', -MINUTE)];
    await open();

    expect(provider('codex')).toHaveTextContent('limit reached');
    expect(within(provider('codex')).getByTitle('Resets in 1h 30m')).toBeInTheDocument();
    expect(provider('claude')).toHaveTextContent('unknown');
  });

  it('shows what is left of both windows and when each resets', async () => {
    limits = [left('5h', 41.2, 90 * MINUTE), left('7d', 80, 47 * 60 * MINUTE)];
    await open();

    expect(meters('claude')).toEqual([
      '5h 42%, claude 5h remaining · Moderate · Resets in 1h 30m',
      '7d 80%, claude 7d remaining · Healthy · Resets in 1d 23h',
    ]);
    expect(provider('codex')).toHaveTextContent('unknown');
  });

  it('shows a window that has not started without a reset, and leaves out one without a number', async () => {
    limits = [left('5h', 100, null), left('7d', null, 60 * MINUTE)];
    await open();

    expect(meters('claude')).toEqual(['5h 100%, claude 5h remaining · Healthy']);
  });

  it('forgets a number at the reset of its window and two hours after it was read', async () => {
    limits = [left('5h', 30, 2 * MINUTE), left('7d', 60, 47 * 60 * MINUTE, 118 * MINUTE)];
    await open();
    expect(meters('claude')).toHaveLength(2);

    await seconds(130);
    expect(meters('claude')).toHaveLength(0);
    expect(provider('claude')).toHaveTextContent('unknown');
  });

  it('keeps showing a used-up window until its reset, however long ago it was read', async () => {
    limits = [left('5h', 0, null, 10 * 60 * MINUTE), left('7d', 0, 30 * 60 * MINUTE, 10 * 60 * MINUTE)];
    await open();

    expect(meters('claude')).toEqual(['7d 0%, claude 7d remaining · Low · Resets in 1d 6h']);
  });

  it('puts a refusal before the numbers', async () => {
    limits = [{ ...reached('claude', 90 * MINUTE), window_kind: '5h' }, left('7d', 80, 47 * 60 * MINUTE)];
    await open();

    expect(provider('claude')).toHaveTextContent('limit reached');
    expect(meters('claude')).toHaveLength(0);
  });

  it('keeps the days and the hours of a reset that is far away', async () => {
    limits = [reached('claude', 47 * 60 * MINUTE)];
    await open();

    expect(within(provider('claude')).getByTitle('Resets in 1d 23h')).toBeInTheDocument();
  });

  it.each([
    ['/api/limits', 'Offline'],
    ['/api/nodes', 'limit reached'],
  ])('still shows what else it knows when %s cannot be read', async (broken, known) => {
    nodes = [node('offline')];
    limits = [reached('codex', 90 * MINUTE)];
    down = broken;
    await open();

    expect(footer()).toHaveTextContent(known);
  });

  it('keeps a refusal until its reset while the limits cannot be read', async () => {
    limits = [reached('codex', 2 * MINUTE)];
    await open();
    down = '/api/limits';

    await seconds(60);
    expect(provider('codex')).toHaveTextContent('limit reached');
    await seconds(70);
    expect(provider('codex')).toHaveTextContent('unknown');
  });

  it.each([3 * MINUTE, -3 * MINUTE])('judges by the time of Nightdokk, not of a browser that is off by %i ms', async (ahead) => {
    browserAhead = ahead;
    nodes = [node('online', ahead)];
    limits = [reached('codex', 90 * MINUTE - ahead)];
    await open();

    expect(footer()).toHaveTextContent('Online');
    expect(within(provider('codex')).getByTitle('Resets in 1h 30m')).toBeInTheDocument();
  });

  it('says that a provider is signed out before its limits, and tells Nightdokk to try again', async () => {
    limits = [left('5h', 41.2, 90 * MINUTE)];
    signIns = [
      { provider: 'claude', works: false, may_try: false },
      { provider: 'codex', works: null, may_try: true },
    ];
    await open();
    expect(provider('claude')).toHaveTextContent('signed out');
    expect(meters('claude')).toHaveLength(0);
    expect(provider('codex')).toHaveTextContent('unknown');

    fireEvent.click(screen.getByRole('button', { name: 'Show provider limits' }));
    expect(screen.getByText('npm run auth:claude')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again with claude' }));
    await seconds(1);

    expect(tried).toEqual(['/api/sign-ins/claude/try-again']);
    expect(screen.getByText(/tries the new sign-in/)).toBeVisible();

    signIns = [{ provider: 'claude', works: true, may_try: true }];
    await seconds(10);
    expect(meters('claude')).toHaveLength(1);
  });

  it('says when it could not be told to try again', async () => {
    signIns = [{ provider: 'claude', works: false, may_try: false }];
    await open();
    down = '/api/sign-ins/claude/try-again';
    fireEvent.click(screen.getByRole('button', { name: 'Show provider limits' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again with claude' }));
    await seconds(1);

    expect(screen.getByRole('alert')).toHaveTextContent('could not be told');
    expect(screen.getByRole('button', { name: 'Try again with claude' })).toBeEnabled();
  });

  it('forgets a failed press once a sign-in was tried', async () => {
    const missing = [{ provider: 'claude', works: false, may_try: false }];
    signIns = missing;
    await open();
    down = '/api/sign-ins/claude/try-again';
    fireEvent.click(screen.getByRole('button', { name: 'Show provider limits' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again with claude' }));
    await seconds(1);
    expect(screen.getByRole('alert')).toBeVisible();

    signIns = [{ provider: 'claude', works: false, may_try: true }];
    await seconds(10);
    expect(screen.getByText(/tries the new sign-in/)).toBeVisible();
    signIns = missing;
    await seconds(10);

    expect(screen.getByRole('button', { name: 'Try again with claude' })).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows what the press changed also when the next look fails', async () => {
    signIns = [{ provider: 'claude', works: false, may_try: false }];
    await open();
    down = '/api/sign-ins';
    fireEvent.click(screen.getByRole('button', { name: 'Show provider limits' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again with claude' }));
    await seconds(1);

    expect(screen.getByText(/tries the new sign-in/)).toBeVisible();
  });

  it('shows a stopped Podman at the next look', async () => {
    await open();
    nodes = [node('offline')];
    await seconds(10);

    expect(footer()).toHaveTextContent('Offline');
  });

  it.each([
    ['the last check is old', () => (nodes = [node('online', 3 * MINUTE)])],
    ['Nightdokk does not answer', () => (down = '/api/nodes')],
  ])('does not call the node online when %s', async (_, happen) => {
    await open();
    happen();
    await seconds(10);

    expect(footer()).toHaveTextContent('Unknown');
    expect(footer()).not.toHaveTextContent('Online');
  });
});
