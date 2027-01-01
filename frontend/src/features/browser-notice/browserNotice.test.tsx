import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { api } from '@/api/client';

type Runs = Awaited<ReturnType<typeof api.runs>>;

const run = (id: string, fields: object) =>
  ({
    id,
    title: `Run ${id}`,
    kind: 'workflow',
    state: 'waiting_input',
    stage: 'work',
    reason: null,
    question: null,
    approval: null,
    current_step_id: 'implement',
    usage: { input_tokens: 0, output_tokens: 0 },
    tags: [],
    session_ids: [],
    steps: [],
    started_at: null,
    finished_at: null,
    updated_at: '2026-12-05T11:00:00Z',
    ...fields,
  }) as unknown as Runs[number];
const asks = (id: number) => ({ question: { session_id: 's', id, prompt: 'Which file?' } });

const talk = (id: string, fields: object = {}) =>
  ({
    kind: 'session',
    id,
    title: 'Talk',
    question: { session_id: id, id: 5, prompt: 'Which file?' },
    archiving: false,
    archived_at: null,
    ...fields,
  }) as unknown as Runs[number];

class FakeNotification {
  static permission = 'default';
  static answer = 'granted';
  static shown: FakeNotification[] = [];
  static requestPermission = vi.fn(() => {
    FakeNotification.permission = FakeNotification.answer;
    return Promise.resolve(FakeNotification.answer);
  });
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(
    readonly title: string,
    readonly options: { body?: string; tag: string },
  ) {
    FakeNotification.shown.push(this);
  }
}

let runs: Runs;
let sessions: Runs;
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const next = () => settle(5_000);
const titles = () => FakeNotification.shown.map(({ title }) => title);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('isSecureContext', true);
  FakeNotification.shown = [];
  FakeNotification.permission = 'granted';
  FakeNotification.answer = 'granted';
  FakeNotification.requestPermission.mockClear();
  window.localStorage.setItem('nightdokk:notifications', 'on');
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  runs = [run('a', asks(1))];
  sessions = [];
  vi.spyOn(api, 'runs').mockImplementation(() => Promise.resolve(runs));
  vi.spyOn(api, 'askingSessionRuns').mockImplementation(() => Promise.resolve(sessions));
});
afterEach(() => {
  window.localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(hash = '#/agents/requests') {
  window.location.hash = hash;
  render(<App />);
  await settle();
}

describe('something that starts to wait for you', () => {
  it('is in the title of the tab, and leaves it when nothing waits', async () => {
    await open();
    expect(document.title).toBe('(1) Nightdokk');
    sessions = [talk('x')];
    await next();
    expect(document.title).toBe('(2) Nightdokk');
    runs = [];
    sessions = [];
    await next();
    expect(document.title).toBe('Nightdokk');
  });

  it('does not count a question that an archive closed', async () => {
    runs = [];
    sessions = [talk('x', { archiving: true }), talk('y', { archived_at: '2026-12-05T11:00:00Z' })];
    await open();
    expect(document.title).toBe('Nightdokk');
  });

  it('is shown once, and not when it already waited as you opened the page', async () => {
    await open();
    expect(titles()).toEqual([]);
    runs = [...runs, run('b', { approval: { session_id: 't' } })];
    await next();
    await next();
    expect(titles()).toEqual(['Run b']);
    runs = [run('a', asks(2))];
    await next();
    expect(titles()).toEqual(['Run b', 'Run a']);
  });

  it('opens its run when you click the notification', async () => {
    await open();
    runs = [run('b', asks(3))];
    await next();
    vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    act(() => FakeNotification.shown[0]?.onclick?.());
    expect(window.location.hash).toBe('#/run/b/chat');
  });

  it('is not announced twice after the connection was lost', async () => {
    await open();
    vi.mocked(api.runs).mockRejectedValueOnce(new Error('offline'));
    await next();
    expect(document.title).toBe('Nightdokk');
    await next();
    expect(document.title).toBe('(1) Nightdokk');
    expect(titles()).toEqual([]);
  });

  it.each([
    ['you look at the page', () => vi.spyOn(document, 'hasFocus').mockReturnValue(true)],
    ['you did not turn it on', () => window.localStorage.clear()],
    ['the page is not secure', () => vi.stubGlobal('isSecureContext', false)],
  ])('only changes the title when %s', async (_case, given) => {
    given();
    await open();
    runs = [...runs, run('b', asks(4))];
    await next();
    expect(document.title).toBe('(2) Nightdokk');
    expect(titles()).toEqual([]);
  });
});

describe('the switch in Settings', () => {
  const toggle = () => screen.getByRole('switch', { name: 'Browser notifications' });
  beforeEach(() => {
    window.localStorage.clear();
    FakeNotification.permission = 'default';
  });

  it('asks the browser only after your click', async () => {
    await open('#/settings');
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    fireEvent.click(toggle());
    await settle();
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(toggle()).toBeChecked();
    fireEvent.click(toggle());
    await settle();
    expect(toggle()).not.toBeChecked();
  });

  it('stays off and says so when you refuse', async () => {
    FakeNotification.answer = 'denied';
    await open('#/settings');
    fireEvent.click(toggle());
    await settle();
    expect(toggle()).not.toBeChecked();
    expect(toggle()).toBeDisabled();
    expect(screen.getByText(/Your browser blocks notifications/)).toBeInTheDocument();
  });

  it('cannot be turned on where the browser does not allow it', async () => {
    vi.stubGlobal('isSecureContext', false);
    await open('#/settings');
    expect(toggle()).toBeDisabled();
    expect(screen.getByText(/only over HTTPS/)).toBeInTheDocument();
  });
});
