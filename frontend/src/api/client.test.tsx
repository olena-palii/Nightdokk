import { act, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { useEventStream } from '@/hooks/useEventStream';
import { api } from './client';

afterEach(() => vi.unstubAllGlobals());

test('reports the HTTP status and validation messages', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: [{ msg: 'Field required' }] }), { status: 422 })));
  await expect(api.health()).rejects.toMatchObject({
    name: 'ApiError',
    status: 422,
    message: 'Field required',
  });
});

const frame = (id: number, kind: string, payload: unknown) =>
  JSON.stringify({ id, session_id: 'session', kind, payload_json: JSON.stringify(payload), created_at: '2026-01-01T00:00:00Z' });

function renderStream(frames: string[]) {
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
  render(createElement(EventList));
  act(() => {
    for (const data of frames) source.dispatchEvent(new MessageEvent('message', { data }));
  });
  const texts = (name: string) =>
    within(screen.getByRole('list', { name }))
      .queryAllByRole('listitem')
      .map((item) => item.textContent);
  return { connect, close, events: texts('Session events'), rejected: texts('Rejected events') };
}

test('accumulates events once and closes on a final state', () => {
  const first = frame(1, 'tool_call', { name: 'read' });
  const long = frame(2, 'input_requested', { truncated: true });
  const last = frame(3, 'state_changed', { state: 'completed' });

  const stream = renderStream([first, first, long, last]);

  expect(stream.connect).toHaveBeenCalledWith('/api/sessions/session/events/stream');
  expect(stream.events).toEqual(['tool_call', 'input_requested', 'state_changed']);
  expect(stream.rejected).toEqual([]);
  expect(stream.close).toHaveBeenCalledOnce();
});

test('keeps the stream open when a session starts running', () => {
  const stream = renderStream([frame(1, 'state_changed', { state: 'running' })]);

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
