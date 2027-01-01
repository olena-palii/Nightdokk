import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const MINUTE = 60_000;
const from = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString();

let nodes: unknown[];
let limits: unknown[];
let down: boolean;

const node = (status: string, beatAgo = 0) => ({ transport: { kind: 'local' }, status, last_heartbeat_at: from(-beatAgo) });
const reached = (provider: string, resetsIn: number) => ({ provider, remaining_pct: 0, resets_at: from(resetsIn) });

const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

const footer = () => screen.getByRole('group', { name: 'Provider limits' });
const provider = (name: string) => within(footer()).getByRole('group', { name: `${name} limits` });
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));

async function open() {
  render(<App />);
  await seconds(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  nodes = [node('online')];
  limits = [];
  down = false;
  window.location.hash = '#/agents';
  vi.stubGlobal('fetch', (url: string) => {
    if (url === '/api/nodes') return down ? Promise.reject(new TypeError('Failed to fetch')) : reply(nodes);
    if (url === '/api/limits') return reply(limits);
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

  it('shows a stopped Podman at the next look', async () => {
    await open();
    nodes = [node('offline')];
    await seconds(10);

    expect(footer()).toHaveTextContent('Offline');
  });

  it.each([
    ['the last check is old', () => (nodes = [node('online', 3 * MINUTE)])],
    ['Nightdokk does not answer', () => (down = true)],
  ])('does not call the node online when %s', async (_, happen) => {
    await open();
    happen();
    await seconds(10);

    expect(footer()).toHaveTextContent('Unknown');
    expect(footer()).not.toHaveTextContent('Online');
  });
});
