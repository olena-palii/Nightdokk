import { expect, it } from 'vitest';
import type { NewEvent } from '../core/events.ts';
import { later } from '../core/time.ts';
import { idOf, NOW } from '../test/samples.ts';
import { storedSession } from '../test/storedSession.ts';
import { SqliteEventRepository } from './events.ts';

const toolCall = (name: string): NewEvent => ({ kind: 'tool_call', payload: { name } });

function stored() {
  const { database, session } = storedSession();
  return { session, events: new SqliteEventRepository(database) };
}

it('event limit counts utf8 bytes', () => {
  const { session, events } = stored();
  const name = `a${'é'.repeat(4090)}`;
  const first = events.appendEvent(session.id, toolCall(name), NOW);
  const second = events.appendEvent(session.id, toolCall(`a${name}`), NOW);
  expect(first).toEqual({ id: first.id, session_id: session.id, kind: 'tool_call', payload_json: `{"name":"${name}"}`, created_at: NOW });
  expect(Buffer.byteLength(first.payload_json)).toBe(8192);
  expect(second.payload_json).toBe('{"truncated":true}');
  expect(events.listEvents(session.id, { afterId: first.id })).toEqual([second]);
  expect(events.countEvents(session.id)).toBe(2);
  expect(events.countEvents(idOf(9))).toBe(0);
});

it('lists the events of one session and kind in the order in which they were saved', () => {
  const { session, events } = stored();
  const question = events.appendEvent(session.id, { kind: 'input_requested', payload: { prompt: 'Which?' } }, later(NOW, 5));
  const call = events.appendEvent(session.id, toolCall('bash'), NOW);
  expect(events.listEvents(session.id)).toEqual([question, call]);
  expect(events.listEvents(session.id, { kind: 'tool_call' })).toEqual([call]);
  expect(events.listEvents(idOf(9))).toEqual([]);
});

it('only the first report of a container counts', () => {
  const { session, events } = stored();
  expect(['one', 'one', 'two'].map((container) => events.claimNetworkReport(session.id, container))).toEqual([true, false, true]);
});
