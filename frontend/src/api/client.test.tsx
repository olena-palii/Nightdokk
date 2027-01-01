import { act, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { useEventStream } from '@/hooks/useEventStream';
import { onConnection } from './answers';
import { api } from './client';

afterEach(() => vi.unstubAllGlobals());

test('reports the HTTP status and validation messages', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: [{ msg: 'Field required' }] }), { status: 422 })));
  await expect(api.health(new AbortController().signal)).rejects.toMatchObject({
    name: 'ApiError',
    status: 422,
    message: 'Field required',
  });
});

test('tells that Nightdokk answered also after an action and a refusal, but not without an answer', async () => {
  const heard = vi.fn();
  const stopListening = onConnection(heard);
  const fetched = vi.fn().mockRejectedValueOnce(new TypeError('Load failed'));
  vi.stubGlobal('fetch', fetched);
  await expect(api.changeBackupSettings({ auto_backup: true })).rejects.toThrow('Nightdokk does not answer');
  expect(heard).not.toHaveBeenCalled();
  fetched.mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('{}', { status: 409 }));
  await api.changeBackupSettings({ auto_backup: true });
  await expect(api.changeBackupSettings({ auto_backup: true })).rejects.toThrow();
  expect(heard.mock.calls).toEqual([[false], [false]]);
  stopListening();
});

const issue = { title: 'Slow test', details: '', priority: 'P1', tags: ['ci'], process_cause: null } as const;
const decision = { kind: 'fix_now', reason: 'Quick', useful: true } as const;

test.each([
  ['POST', '/api/runs', { task: 'Fix it', tags: ['ci'], key: 'k1' }, () => api.startRun('Fix it', ['ci'], 'k1')],
  ['POST', '/api/runs/run/approve', { session_id: 'step' }, () => api.approve('run', 'step')],
  ['POST', '/api/runs/run/issues', issue, () => api.addIssue('run', { ...issue, tags: [...issue.tags] })],
  ['PUT', '/api/issues/issue/decision', decision, () => api.decideIssue('issue', decision)],
])('sends %s %s with the fields that the server reads', async (method, path, body, send) => {
  const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response('{}')));
  vi.stubGlobal('fetch', fetched);
  await send();
  const [url, init] = fetched.mock.calls[0] ?? [];
  expect([init?.method, url, JSON.parse(init?.body as string)]).toEqual([method, path, body]);
});

test('sends a reply with the number of its question and its files', async () => {
  const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response('{}')));
  vi.stubGlobal('fetch', fetched);
  const file = new File(['log'], 'build.log');
  await api.reply('step', 7, 'Use main', [file]);
  const [url, init] = fetched.mock.calls[0] ?? [];
  expect(url).toBe('/api/sessions/step/reply');
  expect([...(init?.body as FormData).entries()]).toEqual([
    ['question', '7'],
    ['text', 'Use main'],
    ['files', file],
  ]);
});

const frame = (id: number, kind: string, payload: unknown) =>
  JSON.stringify({ id, session_id: 'session', kind, payload_json: JSON.stringify(payload), created_at: '2026-01-01T00:00:00Z' });

function renderStream(frames: string[], lastEvent?: string) {
  const source = new EventTarget();
  const close = vi.fn();
  const connect = vi.fn(function () {
    return Object.assign(source, { close });
  });
  vi.stubGlobal('EventSource', connect);
  function EventList() {
    const { events, rejected } = useEventStream('session');
    return createElement(
      'div',
      null,
      createElement(
        'ul',
        { 'aria-label': 'Session events' },
        events.map((event) => createElement('li', { key: event.id }, event.kind)),
      ),
      createElement(
        'ul',
        { 'aria-label': 'Rejected events' },
        rejected.map((entry) => createElement('li', { key: entry.data }, entry.problem)),
      ),
    );
  }
  vi.useFakeTimers();
  render(createElement(EventList));
  act(() => {
    for (const data of frames) source.dispatchEvent(new MessageEvent('message', { data }));
    if (lastEvent) source.dispatchEvent(new Event(lastEvent));
    vi.advanceTimersByTime(1_000);
  });
  vi.useRealTimers();
  const texts = (name: string) =>
    within(screen.getByRole('list', { name }))
      .queryAllByRole('listitem')
      .map((item) => item.textContent);
  return { connect, close, events: texts('Session events'), rejected: texts('Rejected events') };
}

test('accumulates events once and closes when the server says that nothing follows', () => {
  const first = frame(1, 'tool_call', { name: 'read' });
  const long = frame(2, 'input_requested', { truncated: true });
  const last = frame(3, 'state_changed', { state: 'completed' });

  const stream = renderStream([first, first, long, last], 'over');

  expect(stream.connect).toHaveBeenCalledWith('/api/sessions/session/events/stream');
  expect(stream.events).toEqual(['tool_call', 'input_requested', 'state_changed']);
  expect(stream.rejected).toEqual([]);
  expect(stream.close).toHaveBeenCalledOnce();
});

test.each(['running', 'completed'])('keeps the stream open when a session becomes %s, because a run may continue it', (state) => {
  const stream = renderStream([frame(1, 'state_changed', { state })]);

  expect(stream.events).toEqual(['state_changed']);
  expect(stream.close).not.toHaveBeenCalled();
});

test('passes a warning about an unread line of output into the events', () => {
  const stream = renderStream([frame(3, 'warning', { shape: 'non_json', provider: 'claude', stream_offset: 0 })]);

  expect(stream.events).toEqual(['warning']);
  expect(stream.rejected).toEqual([]);
});

test('passes the hosts a session was refused into the events', () => {
  const stream = renderStream([frame(3, 'network_blocked', { hosts: [{ host: 'evil.example', count: 2 }], more_hosts: 0 })]);

  expect(stream.events).toEqual(['network_blocked']);
  expect(stream.rejected).toEqual([]);
});

test.each([
  ['broken JSON', '{', 'The frame is not a session event'],
  ['an unknown kind', frame(1, 'renamed', {}), 'The frame is not a session event'],
  ['an id of zero', frame(0, 'tool_call', { name: 'read' }), 'The frame is not a session event'],
  ['a fractional id', frame(1.5, 'tool_call', { name: 'read' }), 'The frame is not a session event'],
  ['another session', frame(1, 'tool_call', { name: 'read' }).replace('"session"', '"other"'), 'The event belongs to another session'],
  ['a missing field', frame(1, 'user_reply', { text: 'yes' }), 'The payload does not match its kind, user_reply'],
  ['an extra field', frame(1, 'tool_call', { name: 'read', input: {} }), 'The payload does not match its kind, tool_call'],
  ['an unknown state', frame(1, 'state_changed', { state: 'lost' }), 'The payload does not match its kind, state_changed'],
  [
    'a blocked host without a count',
    frame(1, 'network_blocked', { hosts: [{ host: 'evil.example', count: 0 }], more_hosts: 0 }),
    'The payload does not match its kind, network_blocked',
  ],
])('reports %s once instead of dropping it', (_case, data, problem) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const stream = renderStream([data, data]);

  expect(stream.events).toEqual([]);
  expect(stream.rejected).toEqual([problem]);
  expect(log).toHaveBeenCalledWith(`Live event rejected: ${problem}`, data);
  log.mockRestore();
});

test('reads the runs of all sessions, also when they fill more than one page', async () => {
  const ids = Array.from({ length: 1_000 }, (_, index) => `run-${String(index)}`);
  const fetched = vi.fn<(url: string) => Promise<Response>>((url) => {
    const before = new URL(url, 'http://localhost').searchParams.get('before');
    const from = before === null ? 0 : ids.indexOf(before) + 1;
    return Promise.resolve(new Response(JSON.stringify(ids.slice(from, from + 500).map((id) => ({ id })))));
  });
  vi.stubGlobal('fetch', fetched);
  const runs = await api.sessionRuns(new AbortController().signal);
  expect(runs.map(({ id }) => id)).toEqual(ids);
  expect(fetched).toHaveBeenCalledTimes(3);
});

test('asks only for the sessions with an open question, in one request', async () => {
  const fetched = vi.fn<(url: string) => Promise<Response>>(() => Promise.resolve(new Response('[]')));
  vi.stubGlobal('fetch', fetched);
  await api.askingSessionRuns(new AbortController().signal);
  expect(fetched.mock.calls.map(([url]) => url)).toEqual(['/api/runs?kind=session&asking=true&limit=500']);
});
